//! How long widget pages are kept, how many, and the warm browser (card
//! 93a92872). Kept in the client's own client.json ("widgetPageMinutes",
//! "widgetPages", "warmBrowser"), with its other keys left as they are;
//! shown in Settings › Desktop App (the "device-widgets" part) and applied
//! at once: the tick reads them every time, the browser host's idle floor
//! and the warm browser are set when they change.
//!
//! CRUNDI_WIDGET_GRACE_SECS and CRUNDI_WIDGET_PAGES override them for the
//! tests.
//!
//! "Mute sounds" of a native widget is kept here too, per widget on this
//! device as the web's (its local storage `crundi_widget_muted:<pkey>/<id>`):
//! "widgetMuted", a list of "<pkey>/<id>".

use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::time::Duration;

/// The settings as kept.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Prefs {
    /// A widget page (the Widgets tab, a pane of its own) kept this long unseen.
    pub minutes: u32,
    /// At most this many widget pages live.
    pub pages: u32,
    /// The browser started after the window is up, and kept.
    pub warm: bool,
}

impl Default for Prefs {
    fn default() -> Self { Prefs { minutes: 10, pages: 5, warm: false } }
}

/// The choices the rows offer (a kept value that is not one is added).
pub const MINUTES: [u32; 6] = [2, 5, 10, 15, 30, 60];
pub const PAGES: [u32; 8] = [1, 2, 3, 4, 5, 6, 8, 10];
const MAX_MINUTES: u32 = 240;
const MAX_PAGES: u32 = 20;

impl Prefs {
    /// From client.json: a missing or bad key is its default.
    pub fn from_json(v: &Value) -> Prefs {
        let d = Prefs::default();
        let num = |k: &str, max: u32, or: u32| v.get(k).and_then(|x| x.as_u64()).filter(|n| (1..=max as u64).contains(n)).map(|n| n as u32).unwrap_or(or);
        Prefs {
            minutes: num("widgetPageMinutes", MAX_MINUTES, d.minutes),
            pages: num("widgetPages", MAX_PAGES, d.pages),
            warm: v.get("warmBrowser").and_then(|x| x.as_bool()).unwrap_or(d.warm),
        }
    }

    /// client.json with these three keys set, the others kept.
    pub fn into_json(self, mut v: Value) -> Value {
        if !v.is_object() { v = json!({}); }
        v["widgetPageMinutes"] = json!(self.minutes);
        v["widgetPages"] = json!(self.pages);
        v["warmBrowser"] = json!(self.warm);
        v
    }

    /// How long a widget page is kept unseen (`env`: CRUNDI_WIDGET_GRACE_SECS).
    pub fn grace(&self, env: Option<&str>) -> Duration {
        env.and_then(|s| s.parse::<f64>().ok()).filter(|s| *s >= 0.0).map(Duration::from_secs_f64)
            .unwrap_or(Duration::from_secs(self.minutes as u64 * 60))
    }

    /// How many widget pages may be live (`env`: CRUNDI_WIDGET_PAGES).
    pub fn cap(&self, env: Option<&str>) -> usize {
        env.and_then(|s| s.parse::<usize>().ok()).filter(|n| *n >= 1).unwrap_or(self.pages as usize)
    }
}

/// A row's choices with `cur` among them, in order: (labels, values, index).
pub fn choices(presets: &[u32], cur: u32, label: impl Fn(u32) -> String) -> (Vec<SharedString>, Vec<u32>, usize) {
    let mut vals: Vec<u32> = presets.to_vec();
    if !vals.contains(&cur) { vals.push(cur); vals.sort_unstable(); }
    let i = vals.iter().position(|v| *v == cur).unwrap_or(0);
    (vals.iter().map(|v| SharedString::from(label(*v))).collect(), vals, i)
}

pub fn minutes_label(m: u32) -> String { if m == 1 { "1 minute".into() } else { format!("{m} minutes") } }
pub fn pages_label(n: u32) -> String { if n == 1 { "1 page".into() } else { format!("{n} pages") } }

// ─── The kept settings ───

struct PrefsG(Prefs);
impl Global for PrefsG {}

fn client_file() -> std::path::PathBuf { crundi_core::store::config_dir().join("client.json") }

/// The settings now.
pub fn get(cx: &App) -> Prefs { cx.try_global::<PrefsG>().map(|p| p.0).unwrap_or_default() }

/// How long a widget page is kept unseen, now.
pub fn grace(cx: &App) -> Duration { get(cx).grace(std::env::var("CRUNDI_WIDGET_GRACE_SECS").ok().as_deref()) }

/// How many widget pages may be live, now.
pub fn cap(cx: &App) -> usize { get(cx).cap(std::env::var("CRUNDI_WIDGET_PAGES").ok().as_deref()) }

/// At the app's start: read, the host's idle floor set, and with the warm
/// browser on, the browser started once the window is up.
pub fn init(cx: &mut App) {
    let raw = crundi_shell::local::client_raw();
    let p = Prefs::from_json(&raw);
    cx.set_global(PrefsG(p));
    cx.set_global(MutedG(muted_from(&raw)));
    crundi_webview::set_idle_floor(grace(cx));
    if p.warm {
        cx.spawn(async move |cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_secs(2)).await;
            cx.update(|cx| if get(cx).warm { crundi_webview::set_warm(true); });
        }).detach();
    }
}

/// A change from the rows (or the driver): kept, applied at once.
pub fn set(p: Prefs, cx: &mut App) {
    let was = get(cx);
    cx.set_global(PrefsG(p));
    let v = p.into_json(crundi_shell::local::client_raw());
    let f = client_file();
    if let Some(d) = f.parent() { let _ = std::fs::create_dir_all(d); }
    if std::fs::write(&f, serde_json::to_string_pretty(&v).unwrap_or_default()).is_err() {
        super::toast_error(cx, "The setting could not be saved");
    }
    crundi_webview::set_idle_floor(grace(cx));
    if was.warm != p.warm { crundi_webview::set_warm(p.warm); }
    crate::compat::settings_part_changed(cx);
}

// ─── Mute sounds ───

struct MutedG(Vec<String>);
impl Global for MutedG {}

/// The muted widgets kept in client.json ("<pkey>/<id>").
pub fn muted_from(v: &Value) -> Vec<String> {
    v.get("widgetMuted").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

fn mute_key(project: &str, id: &str) -> String { format!("{}/{id}", super::pkey(project)) }

/// Is a widget's sound muted on this device?
pub fn muted(project: &str, id: &str, cx: &App) -> bool {
    let k = mute_key(project, id);
    cx.try_global::<MutedG>().is_some_and(|m| m.0.contains(&k))
}

/// Mute sounds on or off for a widget: kept, the other keys left as they are.
pub fn toggle_mute(project: &str, id: &str, cx: &mut App) {
    let k = mute_key(project, id);
    let mut list = cx.try_global::<MutedG>().map(|m| m.0.clone()).unwrap_or_default();
    if let Some(i) = list.iter().position(|x| *x == k) { list.remove(i); } else { list.push(k); }
    cx.set_global(MutedG(list.clone()));
    let mut v = crundi_shell::local::client_raw();
    if !v.is_object() { v = json!({}); }
    v["widgetMuted"] = json!(list);
    let f = client_file();
    if let Some(d) = f.parent() { let _ = std::fs::create_dir_all(d); }
    if std::fs::write(&f, serde_json::to_string_pretty(&v).unwrap_or_default()).is_err() {
        super::toast_error(cx, "The setting could not be saved");
    }
    super::bump(cx);
}

/// The driver's look.
pub fn props(cx: &App) -> Value {
    let p = get(cx);
    json!({ "minutes": p.minutes, "pages": p.pages, "warm": p.warm, "graceSecs": grace(cx).as_secs_f64(), "cap": cap(cx),
        "hostIdleSecs": crundi_webview::idle_grace().as_secs_f64(), "hostWarm": crundi_webview::warm(),
        "muted": cx.try_global::<MutedG>().map(|m| m.0.clone()).unwrap_or_default() })
}

// ─── Settings › Desktop App ───

/// The three rows (the Desktop App section's own look: a title, a line
/// under it, the control on the right).
pub fn part(_window: &mut Window, cx: &mut App) -> AnyElement {
    crundi_core::driver::rendered("widget-prefs");
    let p = get(cx);
    let row = |title: &str, sub: &str, control: AnyElement| div().flex().items_center().gap(T::SP_12)
        .child(div().flex().flex_col().gap(T::SP_2).flex_1().min_w_0()
            .child(div().text_size(T::TEXT_14).text_color(T::text()).child(title.to_string()))
            .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(sub.to_string())))
        .child(div().flex().flex_none().child(control));
    let (ml, mv, mi) = choices(&MINUTES, p.minutes, minutes_label);
    let (pl, pv, pi) = choices(&PAGES, p.pages, pages_label);
    div().flex().flex_col().gap(T::SP_12)
        .child(row("Keep widget pages loaded for",
            "A widget in the Widgets tab or in a pane of its own comes back at once, as you left it, within this time. Elsewhere 30 seconds.",
            w::select("widget-minutes", ml, Some(mi), "", false, move |i, _, cx| {
                let v = mv.get(i).copied().unwrap_or(10);
                set(Prefs { minutes: v, ..get(cx) }, cx);
            }).into_any_element()))
        .child(row("Widget pages kept loaded",
            "At most this many; past it, the one seen longest ago is freed first. One on screen never is.",
            w::select("widget-pages", pl, Some(pi), "", false, move |i, _, cx| {
                let v = pv.get(i).copied().unwrap_or(5);
                set(Prefs { pages: v, ..get(cx) }, cx);
            }).into_any_element()))
        .child(row("Start the browser in the background when the app opens",
            "Widgets, embeds and drawer pages then open without waiting for the browser. It uses its memory from launch.",
            w::switch("warm-browser", p.warm, |v, _, cx| set(Prefs { warm: *v, ..get(cx) }, cx)).into_any_element()))
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn kept_in_client_json_with_its_other_keys() {
        assert_eq!(Prefs::from_json(&json!({})), Prefs { minutes: 10, pages: 5, warm: false });
        assert_eq!(Prefs::from_json(&json!({ "widgetPageMinutes": 30, "widgetPages": 2, "warmBrowser": true })), Prefs { minutes: 30, pages: 2, warm: true });
        // Out of range or the wrong kind: the default.
        assert_eq!(Prefs::from_json(&json!({ "widgetPageMinutes": 0, "widgetPages": 99, "warmBrowser": "yes" })), Prefs::default());
        let v = Prefs { minutes: 15, pages: 3, warm: true }.into_json(json!({ "mode": "remote", "mini": false }));
        assert_eq!(v["mode"], "remote");
        assert_eq!(v["mini"], false);
        assert_eq!(Prefs::from_json(&v), Prefs { minutes: 15, pages: 3, warm: true });
        assert!(Prefs::default().into_json(Value::Null).is_object());
        // Mute sounds: a list of "<pkey>/<id>"; anything else is none.
        assert_eq!(muted_from(&json!({ "widgetMuted": ["p/a", 3, "p/b"] })), vec!["p/a", "p/b"]);
        assert!(muted_from(&json!({ "widgetMuted": "p/a" })).is_empty());
    }

    #[::core::prelude::v1::test]
    fn the_tests_variables_win() {
        let p = Prefs::default();
        assert_eq!(p.grace(None), Duration::from_secs(600));
        assert_eq!(p.grace(Some("4")), Duration::from_secs(4));
        assert_eq!(p.grace(Some("x")), Duration::from_secs(600));
        assert_eq!(p.cap(None), 5);
        assert_eq!(p.cap(Some("2")), 2);
        assert_eq!(p.cap(Some("0")), 5);
    }

    #[::core::prelude::v1::test]
    fn the_rows_choices() {
        let (l, v, i) = choices(&MINUTES, 10, minutes_label);
        assert_eq!((v[i], l[i].as_ref()), (10, "10 minutes"));
        // A kept value that is not a preset is offered too, in its place.
        let (l, v, i) = choices(&MINUTES, 3, minutes_label);
        assert_eq!(v, vec![2, 3, 5, 10, 15, 30, 60]);
        assert_eq!((i, l[i].as_ref()), (1, "3 minutes"));
        assert_eq!(pages_label(1), "1 page");
        assert_eq!(minutes_label(1), "1 minute");
    }
}
