//! The top bar's leaves (cut from views.rs, nothing changed on screen): the
//! usage rows behind the bar, the mark and the project with a panel's chips
//! (TopBar), the "updated … ago" pill, Telegram and a collaborator's Push /
//! Ask to merge (TopRight), Cru's mark, the approvals button and the window
//! buttons. The Shell lays them out side by side (views.rs `top_bar`); what
//! ticks or moves redraws only its own leaf (rules 3 and 6).

use crate::{registry, slots::{self, measured, Slot}, Stores};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;
use std::sync::Arc;

/// A usage label at `at` (0-1) of its row: just after the fill's end, or
/// past 85% just inside it; on the row's top (usage) or bottom (time) edge.
fn usage_label(at: f32, top: bool) -> Div {
    let d = div().absolute().whitespace_nowrap().text_size(T::TEXT_9);
    let d = if at > 0.85 { d.right(relative(1.0 - at)).pr(T::SP_6) } else { d.left(relative(at)).pl(T::SP_6) };
    if top { d.top(px(1.)) } else { d.bottom(px(1.)) }
}

/// The bar's background and, for the owner, the weekly and 5-hour usage
/// bars behind the whole bar (the web's #usage-bg). Redrawn each minute
/// while there is usage (its countdowns), alone.
pub struct UsageRows { stores: Stores, _sub: Subscription }

impl UsageRows {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let _sub = cx.observe(&stores.usage, |_, _, cx| cx.notify());
        UsageRows { stores, _sub }
    }
}

impl Render for UsageRows {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("usage-rows");
        let now = crundi_core::time::now_secs();
        let r = self.stores.usage.read(cx).usage.as_ref().and_then(|(v, _)| crate::usage::rows(v, now));
        let mut rows = div().absolute().inset_0().flex().flex_col();
        if let Some(r) = r {
            for (i, row) in r.iter().enumerate() {
                let (used, time) = (row.used / 100.0, row.time.unwrap_or(0.0) / 100.0);
                let over_c = { let t = crate::usage::over_strength(row.over); let c = T::yellow().blend(T::red().opacity(t)); c.opacity(0.18 + 0.4 * t) };
                rows = rows.child(div().relative().flex_1().overflow_hidden().when(i > 0, |d| d.border_t_1().border_color(T::border_subtle()))
                    .child(div().absolute().left(px(0.)).top(px(0.)).bottom(px(0.)).w(relative(time)).bg(T::usage_time()))
                    .child(div().absolute().left(px(0.)).top(px(0.)).bottom(px(0.)).w(relative(used)).bg(T::usage_used()))
                    .when(row.over > 0.0, |d| d.child(div().absolute().top(px(0.)).bottom(px(0.)).left(relative(time)).w(relative(row.over / 100.0)).bg(over_c)))
                    // Each row's labels as the web's (.ublabel, placeUsageLabel):
                    // its usage on the row's top edge where the usage fill
                    // ends, its countdown on the row's bottom edge where the
                    // time fill ends; past 85% inside the end, reading leftward.
                    .child(usage_label(used, true).font_weight(T::W_BOLD).text_color(T::text()).opacity(0.9).child(format!("{} {}%", row.tag, row.used.round())))
                    .when(row.time.is_some(), |d| d.child(usage_label(time, false).flex().items_center().gap(T::SP_2).text_color(T::text_secondary()).opacity(0.7)
                        .child(w::icon(IconName::Clock, T::TEXT_9)).child(row.left.clone()))));
            }
        }
        // One paint layer (w::layer): the bar is replayed every frame.
        w::layer(div().relative().size_full().bg(T::bg_secondary()).border_b_1().border_color(T::border()).child(rows))
    }
}

/// The mark and the project ("/ No project" when none is open), then a
/// panel's chips at the right (the "chips" top item, Operations').
pub struct TopBar { stores: Stores, shown: (String, Option<Arc<Image>>), chips: Vec<Slot>, _subs: Vec<Subscription> }

impl TopBar {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let of = |p: &crate::Projects| (p.open_name(), p.icon_of(&p.open));
        // Only the open project's name and icon redraw it (not every state event).
        let mut subs = vec![cx.observe(&stores.projects, move |this: &mut Self, p, cx| {
            let n = of(p.read(cx));
            let same = n.0 == this.shown.0 && match (&n.1, &this.shown.1) { (Some(a), Some(b)) => Arc::ptr_eq(a, b), (None, None) => true, _ => false };
            if !same { this.shown = n; cx.notify(); }
        })];
        let chips: Vec<Slot> = slots::top_items(cx).into_iter().filter(|s| s.name == "chips").collect();
        subs.extend(slots::observe_slots(&chips, cx));
        let shown = of(stores.projects.read(cx));
        TopBar { stores, shown, chips, _subs: subs }
    }
}

impl Render for TopBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("top-bar");
        let (name, picon) = self.shown.clone();
        let chips: Vec<AnyElement> = self.chips.iter().filter_map(|s| (s.draw)(window, cx)).collect();
        // (The mark is Cru's leaf, just before this one.)
        w::layer(div().flex().size_full().min_w_0().items_center().gap(T::SP_12).pl(T::SP_8).overflow_hidden()
            .child(div().text_color(T::text_muted()).child("/"))
            .children(picon.map(w::project_icon))
            // Project ▾: the switcher, under it (project_menu.rs).
            .child({
                let anchor = w::Anchor::of("shl-proj", window, cx);
                let a2 = anchor.clone();
                div().id("shl-proj").relative().flex().items_center().gap(T::S_1).min_w_0().cursor_pointer().text_color(T::text_secondary()).hover(|s| s.text_color(T::text()))
                    .child(div().id("current-project").min_w_0().truncate().child(if name.is_empty() { "No project".to_string() } else { name }))
                    .child(div().flex_none().text_size(T::TEXT_12).child(IconName::ChevronDown))
                    .child(anchor.measure())
                    .tooltip(w::tooltip("Switch project"))
                    .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .on_click(cx.listener(move |this, _, _, cx| crate::project_menu::open_switcher(&this.stores, w::Placement::Below(a2.bounds()), cx)))
            })
            .child(div().flex_1())
            .children(chips))
    }
}

/// When the usage was fetched, in the local time (the web's toLocaleString).
fn local_time(secs_ago: f64) -> String {
    let at = chrono::Local::now() - chrono::Duration::milliseconds((secs_ago * 1000.0) as i64);
    at.format("%-m/%-d/%Y, %-I:%M:%S %p").to_string()
}

/// The usage badge (#usage-updated): "updated … ago"; a click opens Usage.
/// A leaf of its own: its text changes each minute.
pub struct UsagePill { stores: Stores, _sub: Subscription }

impl UsagePill {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let _sub = cx.observe(&stores.usage, |_, _, cx| cx.notify());
        UsagePill { stores, _sub }
    }
}

impl Render for UsagePill {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("usage-pill");
        let now = crundi_core::time::now_secs();
        let u = self.stores.usage.read(cx);
        let age = u.usage.as_ref().filter(|(v, _)| crate::usage::rows(v, now).is_some()).map(|(v, at)| {
            v.get("fetchedAt").and_then(|f| f.as_str()).and_then(crundi_core::time::parse_iso).map(|f| now - f).unwrap_or(at.elapsed().as_secs_f64())
        });
        let stores = self.stores.clone();
        let pill = age.map(|age| div().pl(T::SP_12).child(w::tip(
            w::status_pill("usage-updated", Some(IconName::ChartBar), crate::usage::ago(age), w::PillTone::Neutral)
                .on_click(move |_, window, cx| { registry::run_action(&stores, "open-usage", window, cx); }),
            format!("Claude usage updated {} · click for history chart", local_time(age)))));
        w::layer(measured("pill", div().children(pill)))
    }
}

/// Telegram's badge and a collaborator's Push and Ask to merge. (Cru's mark
/// and the approvals button sit beside it, each a leaf of its own.)
pub struct TopRight {
    stores: Stores,
    /// The Telegram bot: configured, connected, its @name (copied from Usage when it changed).
    tg: Option<(bool, bool, String)>,
    collab: bool,
    pushing: bool,
    merging: bool,
    _subs: Vec<Subscription>,
}

impl TopRight {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let subs = vec![
            // Usage ticks each minute: only Telegram's status redraws this.
            cx.observe(&stores.usage, |this: &mut Self, u, cx| { let t = u.read(cx).tg.clone(); if t != this.tg { this.tg = t; cx.notify(); } }),
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let c = p.read(cx).collaborator(); if c != this.collab { this.collab = c; cx.notify(); } }),
        ];
        TopRight { stores, tg: None, collab: false, pushing: false, merging: false, _subs: subs }
    }

    /// Push your branch (collabPush).
    fn push(&mut self, cx: &mut Context<Self>) {
        let project = self.stores.projects.read(cx).open.clone();
        self.pushing = true;
        cx.notify();
        let me = cx.entity().downgrade();
        crate::call(cx, move |api| api.post("/api/collab/push", &json!({ "project": project })), move |r, cx| {
            let _ = me.update(cx, |t, cx| { t.pushing = false; cx.notify(); });
            match r {
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => crate::toast(cx, format!("Pushed {}", v.get("branch").and_then(|b| b.as_str()).unwrap_or("")), w::Toast::Success),
                Ok(v) => crate::toast(cx, v.get("error").and_then(|e| e.as_str()).unwrap_or("Push failed").to_string(), w::Toast::Error),
                Err(e) => crate::toast(cx, if e.is_empty() { "Push failed".to_string() } else { e }, w::Toast::Error),
            }
        });
    }

    /// Ask the owner to merge your branch (collabAskMerge).
    fn ask_merge(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.entity().downgrade();
        let stores = self.stores.clone();
        w::ask(window, cx, w::Ask { title: "Anything the owner should know before merging?".into(), prompt: Some(String::new()), ..Default::default() }, move |msg, _, cx| {
            let Some(msg) = msg else { return };   // cancelled, as opposed to deliberately blank
            let project = stores.projects.read(cx).open.clone();
            let _ = me.update(cx, |t, cx| { t.merging = true; cx.notify(); });
            let me = me.clone();
            crate::call(cx, move |api| api.post("/api/collab/request", &json!({ "kind": "merge", "project": project, "message": msg })), move |r, cx| {
                let _ = me.update(cx, |t, cx| { t.merging = false; cx.notify(); });
                match r {
                    Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => crate::toast(cx, "Sent to the owner", w::Toast::Success),
                    Ok(v) => crate::toast(cx, v.get("error").and_then(|e| e.as_str()).unwrap_or("Could not send that").to_string(), w::Toast::Error),
                    Err(_) => crate::toast(cx, "Could not send that", w::Toast::Error),
                }
            });
        });
    }
}

/// Telegram's pill (Q8, redesign-8.md 8.1): only while a bot is set up and
/// not connected; a connected bot is said in the connection's popover.
pub fn tg_badge(tg: &Option<(bool, bool, String)>) -> Option<(String, bool)> {
    let (configured, connected, _) = tg.clone()?;
    (configured && !connected).then(|| ("Telegram offline".to_string(), false))
}

impl Render for TopRight {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("top-right");
        // (A collaborator has no reason to see the owner's bot.)
        let tg = tg_badge(&self.tg).filter(|_| !self.collab).map(|(label, on)| w::tip(w::status_pill("tg-badge", None, label, if on { w::PillTone::Connected } else { w::PillTone::Disconnected }), "Telegram: offline"));
        let collab = self.collab;
        let push = collab.then(|| w::tip(w::topbar_act("collab-push", IconName::Upload, "Push", self.pushing)
            .when(!self.pushing, |d| d.on_click(cx.listener(|this, _, _, cx| this.push(cx)))), "Push your branch so the owner can see it"));
        let merge = collab.then(|| w::tip(w::topbar_act("collab-merge", IconName::GitMerge, "Ask to merge", self.merging)
            .when(!self.merging, |d| d.on_click(cx.listener(|this, _, window, cx| this.ask_merge(window, cx)))), "Ask the owner to merge your branch"));
        let any = tg.is_some() || push.is_some();
        // One paint layer (w::layer): replayed every frame.
        w::layer(measured("right", div().flex().items_center().gap(T::SP_12).when(any, |d| d.pl(T::SP_12))
            .children(tg).children(push).children(merge)))
    }
}

/// The mark at the bar's left (8.1; W 541, 2711): it opens Cru, the web's
/// "Talk to Cru" (today's Cru button at the right went; its hover-open is
/// kept here, phase 5 O6). Hover and press tint it; unread reports put a sky
/// dot on it, their count in the tooltip. A collaborator's mark is the logo
/// and does nothing. A leaf of its own: Cru's changes redraw it alone.
pub struct CruButton { stores: Stores, mark: Entity<crate::CruMark>, collab: bool, cru_hover: u64, _subs: Vec<Subscription> }

impl CruButton {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let mark = crate::cru_mark(cx);
        let subs = vec![
            cx.observe(&mark, |_, _, cx| cx.notify()),
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let c = p.read(cx).collaborator(); if c != this.collab { this.collab = c; cx.notify(); } }),
        ];
        CruButton { stores, mark, collab: false, cru_hover: 0, _subs: subs }
    }
}

impl Render for CruButton {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("cru-mark");
        let logo = div().flex_none().child(w::brand_mark_with(T::BRAND_HEAD, true));
        if self.collab { return measured("cru", div().pl(T::SP_16).child(logo)); }
        let stores = self.stores.clone();
        let m = self.mark.read(cx).clone();
        let tip: SharedString = if m.unread > 0 { format!("Talk to Cru ({} unread)", m.unread).into() } else { "Talk to Cru".into() };
        let cru = div().id("cru").relative().flex_none().flex().items_center().p(T::SP_4).rounded(T::R_CONTROL).cursor_pointer()
            .hover(|s| s.bg(T::bg_hover())).active(|s| s.bg(T::bg_tertiary()))
            .child(logo)
            // Where the mark is: Cru's screen opens under it (cru_anchor).
            .child(canvas(|b, _, cx| crate::set_cru_anchor(cx, b), |_, _, _, _| {}).absolute().inset_0())
            .when(m.unread > 0, |d| d.child(w::layer(w::dot(T::sky()).absolute().top(px(1.)).right(px(1.)).border_2().border_color(T::bg_secondary()))))
            .tooltip(w::tooltip(tip))
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(cx.listener(move |this, _, window, cx| { this.cru_hover += 1; registry::run_action(&stores, "cru", window, cx); }))
            .on_hover(cx.listener(|this, on: &bool, window, cx| {
                this.cru_hover += 1;
                let stores = this.stores.clone();
                if !*on { registry::run_action(&stores, "cru-leave", window, cx); return; }
                if window.viewport_size().width < T::CRU_HOVER_MIN_W { return; }
                let n = this.cru_hover;
                cx.spawn_in(window, async move |this, cx| {
                    cx.background_executor().timer(std::time::Duration::from_millis(350)).await;
                    let _ = this.update_in(cx, |this, window, cx| if this.cru_hover == n { registry::run_action(&stores, "cru-hover", window, cx); });
                }).detach();
            }));
        measured("cru", div().pl(T::SP_12).child(cru))
    }
}

/// The approvals button (the "approvals" top item, Operations'): the owner's.
pub struct Approvals { stores: Stores, appr: Vec<Slot>, collab: bool, _subs: Vec<Subscription> }

impl Approvals {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let appr: Vec<Slot> = slots::top_items(cx).into_iter().filter(|s| s.name == "approvals").collect();
        let mut subs = slots::observe_slots(&appr, cx);
        subs.push(cx.observe(&stores.projects, |this: &mut Self, p, cx| { let c = p.read(cx).collaborator(); if c != this.collab { this.collab = c; cx.notify(); } }));
        Approvals { stores, appr, collab: false, _subs: subs }
    }
}

impl Render for Approvals {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let _ = &self.stores;
        let appr: Vec<AnyElement> = if self.collab { vec![] } else { self.appr.iter().filter_map(|s| (s.draw)(window, cx)).collect() };
        let appr: Vec<AnyElement> = appr.into_iter().map(|el| div().relative().flex_none().child(el).into_any_element()).collect();
        let any = !appr.is_empty();
        w::layer(measured("appr", div().flex().items_center().gap(T::SP_12).when(any, |d| d.pl(T::SP_12)).children(appr)))
    }
}

/// Minimise, maximise, close (the web's #win-controls).
pub struct WinButtons;
impl Render for WinButtons {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        w::layer(measured("win", div().flex().items_center().gap(T::SP_12).pl(T::SP_12).pr(T::SP_4)
            .child(w::icon_button("win-min", IconName::Minus, "Minimize").on_click(|_, window, _| window.minimize_window()))
            .child(w::icon_button("win-max", IconName::Square, "Maximize").on_click(|_, window, _| crate::winctl::toggle_maximize(window)))
            .child(w::icon_button("win-close", IconName::X, "Close").on_click(|_, window, cx| crate::close_window(window, cx)))))
    }
}
