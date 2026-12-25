//! Every control the client draws, built once on the theme's tokens (the
//! owner's rule: an area never draws its own copy of one; a duplicate is a
//! blocking finding). gpui-component is wrapped here, once: screens use
//! these functions, not gpui-component's controls directly. A control two
//! areas need and that isn't here yet is a request to the Lead (AREAS.md).
//!
//! The web's names, for finding the reference:
//!   button / primary / danger / ghost   .svc-btn, .svc-add-btn, the dialogs' buttons
//!   icon_button / icon_toggle / toggle  the bars' and the head's buttons
//!   switch, segmented, check            settings' switches, .seg-pref, ticks
//!   input (gpui-component's text box)   .sm-input and the message box
//!   menu_button, context menus          .ctx-menu and the dropdowns
//!   chip, badge, count_badge, tag       chips, CHAT / PLANNING tags, counts, .svc-status
//!   dot, status_badge                   state dots, the connection badge
//!   card, panel, pane_head, toolbar     .svc-card, a pane and its head, bars
//!   tab_row / tab, nav_tab              the drawer's tabs, the project bar's tabs
//!   sidebar_item, dashed_button, outline_button   the sidebar
//!   empty, error_state, loading         the panels' empty, failed and loading lines
//!   list_row                            .file-item
//!   confirm, toast                      confirm(), the toast

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{
    button::{Button, ButtonVariant},
    Disableable as _, WindowExt as _,
};

pub use crundi_theme::IconName;
pub mod find;
pub mod cru_att; pub use cru_att::{att_chip, att_tag, kid_pill, AttChip};
pub mod control; pub use control::{sized, sized_text, icon_of, Ctl};
pub mod looks;
pub mod in_focus; pub use in_focus::{in_focus, InFocus};
pub mod field; pub use field::{search_field, secret_field, secret_state};
pub mod icon_count; pub use icon_count::{icon_count, icon_count_open, icon_count_toned};
pub mod split_button; pub use split_button::{split, split_button, Split};
pub mod pill; pub use pill::{count, plan_pill, pill, pill_box, select_pill, status_dot, tag_link};
pub mod seg;
pub mod menu; pub use menu::{menu_card, still_menu, sub_rows, Anchor, MenuOpts, MenuPic, MenuRow, Placement, RowKind};
pub use gpui_component::input::{Input, InputEvent, InputState};
// One file per control (AREAS.md "A new control"), each once.
pub mod modal; pub use modal::{modal, modal_asks, modal_layer, modal_leave, modal_open, modal_pinned, modal_pinned_edge, modal_top, ModalLayer};
mod spinner; pub use spinner::spinner;
pub mod layer; pub use layer::{layer, text_box, watch_focus, Layer};
mod markdown; pub use markdown::markdown;
pub mod tip; pub use tip::{inner, tip, tooltip};
mod icon; pub use icon::{icon, ico};
pub mod pace_meter; pub use pace_meter::{meter_track, no_sample, over_colour, pace_meter, pace_meter_compact, pace_meter_in, pace_meters, Meters};
pub mod project_pic; pub use project_pic::{letters, project_pic, Pic};
pub mod rail_item; pub use rail_item::{rail, rail_add, rail_dot, rail_foot, rail_foot_box, rail_item};
pub mod panel_head; pub use panel_head::{panel_frame, panel_head, PanelHead};
pub mod jump_list; pub use jump_list::{jump_dialog, jump_field, jump_list, jump_row, Lead};
pub mod crop_view; pub use crop_view::{crop_frame, crop_view, CropView};
pub mod conn_dot; pub use conn_dot::{conn_dot, Conn};
pub mod reconn_line; pub use reconn_line::{reconn_line, reconn_still, Reconn};
pub mod shell_bits; pub use shell_bits::{col_split, win_button, win_row};
pub mod brand_mark; pub use brand_mark::{boot_mark, boot_mark_live, brand_head, brand_mark, brand_mark_with, brand_word, mark_button, sign_in_mark, sign_in_mark_with, warm_marks};
pub mod scrollbar; pub use scrollbar::scrollbar;
pub mod ref_drag; pub use ref_drag::{drag_ref, drag_ref_row, edge_scroll, edge_step, EDGE_TICK, ref_target, ref_target_drag, ref_text, RefDrag, Scroller};
pub mod textarea; pub use textarea::{code_editor, code_state, message_box, textarea, Editor, EditorState, Textarea, TextareaState};
pub mod square; pub use square::{square_button, SquareLook};
pub mod dropdown; pub use dropdown::{dropdown, dropdown_groups, dropdown_of, dropdown_off, SelectField};
pub mod choice; pub use choice::{choice_card, choice_mark, option_tile};
pub mod suggest_row; pub use suggest_row::suggest_row;
pub mod overlay; pub use overlay::{dialog, hold_keys, keys_held, modal_foot, modal_head, overlay_dialog, overlay_modal, Modal};
mod ask; pub use ask::{ask, ask_buttons, ask_buttons_danger, ask_pick, ask_confirm, ask_answer, ask_refocus, ask_release_focus, ask_props, ask_layer, menu_at, menu_close, menu_opener, menu_pick, menu_props, menu_refresh, open_menu, form, leave, Ask, MenuEntry};
pub mod when; pub use when::{when, When, WhenOpts};
pub use crundi_core::when::WhenKind;
pub mod form; pub use form::{alert_line, lose_list, Form, FormField, FormReply, Lose};
pub mod queue_drawer; pub use queue_drawer::{queue_drawer, Drawer};
pub mod disclosure; pub use disclosure::disclosure;
pub mod fold; pub use fold::{disclosure_at, fold_chevron};
pub mod kbd; pub use kbd::kbd;
pub mod meter; pub use meter::meter;
pub mod seg_tabs; pub use seg_tabs::{seg_tabs, seg_tabs_marked, SegTab};
pub mod slider; pub use slider::{range, slider};
pub mod arm_button; pub use arm_button::{arm_button, ArmButton};
pub mod select; pub use select::select;
pub mod link; pub use link::{link, link_sized, muted_link, quiet_link};
pub mod status_line; pub use status_line::{status_line, LineTone};
pub mod spark; pub use spark::{spark, Series};
pub mod paint;
pub mod toast; pub use toast::{toast_layer, Toast, ToastLayer};
pub mod win; pub use win::{layers, main_window_id, set_main_window};
pub mod fields; pub use fields::{set_date, set_time, date_input, datetime_input, date_state, date_value, datetime_state, datetime_value, number_input, number_state, number_value, option_buttons, readonly_box, time_input, time_state, time_value, DatePickerEvent, ReadOnly, TimeFieldEvent};

mod head_button;
pub use head_button::{head_button, menu_item, menu_panel, HeadContent, HeadLook};
pub mod pick_menu; pub use pick_menu::{pick_menu, pick_menu_open, pick_menu_toned, PickItem};
pub mod segmented_icons; pub use segmented_icons::{icon_switch, segmented_icons};
pub mod icon_tag; pub use icon_tag::icon_tag;
pub mod round_button; pub use round_button::{round_button, round_pill_button, round_solid};
pub mod pin_pad; pub use pin_pad::{PinEvent, PinLook, PinPad};
pub mod liquid_mic; pub use liquid_mic::{liquid_mic, radial_glow, Liquid, MicLook};
pub mod label_icon_button; pub use label_icon_button::{label_icon_button, Look};
pub mod leaf_chip; pub use leaf_chip::{leaf_act, leaf_chip, leaf_split};
pub mod pill_button; pub use pill_button::{pill_button, quiet_pill, scrim_button, tone_outline, tone_pill};
pub mod status_pill; pub use status_pill::{status_pill, PillTone};
pub mod code_input; pub use code_input::{code_input, digits_state};
pub mod project_marks; pub use project_marks::{drop_line, factory_mark, remove_mark, sched_mark, update_dot};
pub mod head_tag; pub use head_tag::{head_label_button, head_tag, state_badge, HeadTagLook};
pub mod title_input; pub use title_input::title_input;
pub mod chat_controls; pub use chat_controls::{agent_list_row, agent_row, call_aside, call_card, call_head, call_mark, dock_badge, mono_link, log_copy, log_jump, pick_card, suggest_bubble, suggest_caption};

// The page parts (docs/build/redesign-8.md 6.3, redesign-8-4a.md 4, redesign-8-4b.md 4).
mod sizes;
pub mod part; pub use part::{act, mono, words, Act, Show, Words};
pub mod elapsed; pub use elapsed::elapsed;
// Delivery 2's new controls (redesign-8-2.md 3.6).
pub mod ctx_meter; pub use ctx_meter::{ctx_meter, Ctx};
pub mod token_gauge; pub use token_gauge::gauge;
pub mod parked_card; pub use parked_card::{parked_behind, parked_card, peek_strip, ParkedCard, PeekStrip};
pub mod chat_lines; pub use chat_lines::{alert, chat_icon, recorder, wait_line, AlertLine, Recorder, WaitLine};
pub mod pop; pub use pop::{pop, Pop};
pub mod chat_rows; pub use chat_rows::{day_label, diff_view, sched_more, sched_row, tool_row, upload_row, when_mono, DiffView, SchedRow, ToolRow};
pub mod lrow; pub use lrow::{lrow, LRow, RtLine};
pub mod bar_search; pub use bar_search::{bar_search, search_bar, search_narrow, BarSearch, SearchSaid};
pub mod bar_over; pub use bar_over::{bar_over, bar_over_list, BarOver};
pub mod row2; pub use row2::{row2, Row2};
pub mod sect; pub use sect::{sect, Sect};
pub mod stat; pub use stat::{stat, stats, Stat};
pub mod notice; pub use notice::{failed, not_loaded, notice, LoadError, NotLoaded, Notice, Tone};
pub mod empty_state; pub use empty_state::{empty_state, EmptyState};
pub mod crumbs; pub use crumbs::{bar_meta, bar_space, crumb, crumb_here, crumbs, page_bar, Crumb};
pub mod meter_line; pub use meter_line::{meter_line, meter_steps};
pub mod list_card; pub use list_card::{card_row, list_card, CardLine, CardRow, ListCard};
pub mod set_row; pub use set_row::{set_row, SetRow};
pub mod sel_text; pub use sel_text::{sel_text, SelText};
pub mod copy; pub use copy::{copy_button, copy_text};
pub mod kv; pub use kv::{kv, kv_row, Kv};
pub mod log_buf; pub use log_buf::{Gone, LineKind, LogBuf, LogLine};
pub mod log_view; pub use log_view::{log_view, output_box, LogPane, LogView, OutputBox};
pub mod tree; pub use tree::{tree_row, Tree, TreeKind, TreeRow, TreeState};
pub mod view_page; pub use view_page::{leave_if, view_page, Dirty, PageWidth, ViewPage};
pub mod cols; pub use cols::{cols, cols_beside, Cols};
pub mod drop_mark; pub use drop_mark::{drop_into, drop_mark, drop_rect, paint_drop, Drop};
pub mod foot_band; pub use foot_band::{band_narrow, foot_band, FootBand};
pub mod split_pane; pub use split_pane::{split_at, split_pane, SplitPane, SplitSide};
pub mod code_view; pub use code_view::{code_text, code_view, CodeTint, CodeView};
pub mod code_row; pub use code_row::{code_area, code_row, CodeArea, CodeBox, CodeKind, CodeLine, CodeLook, CodeRow, NumberPress};
pub mod issues_pill; pub use issues_pill::{issue_words, issues_pill};
pub mod zoom_view; pub use zoom_view::{Zoom, ZoomView};
pub mod watch; pub use watch::{watch, Asked, Watch};
pub mod figure; pub use figure::{chart, figure, figure_line, Fig, Figure};
pub mod row_menu; pub use row_menu::{cannot, is_menu_key, row_menu, RowMenu};
pub mod tile_grid; pub use tile_grid::{tile, tile_grid, tile_h, Tile, TileAt, TileGrid, TileLook};

// ─── Buttons ───
//
// DS › Components, Button, Small button, Icon button: every button wears
// one of `looks::Kind` (made once from the tokens in `init`), at a size of
// `control::Ctl` (32, 28 small, 40 large).

pub use looks::{look, Kind};

/// The default button (Cancel, Retry, a card's action): `bg2` with a
/// `line_2` edge, hover `bg3`.
pub fn button(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Button {
    sized(look(Button::new(id), Kind::Default), Some(label.into()), None, false, Ctl::Normal)
}

/// The default button with an icon before its label (a card's Logs, Restart…).
pub fn icon_label_button(id: impl Into<ElementId>, icon: IconName, label: impl Into<SharedString>) -> Button {
    sized(look(Button::new(id), Kind::Default), Some(label.into()), Some(icon), false, Ctl::Normal)
}

/// The primary button with an icon before its label (Upload, Register service).
pub fn primary_icon(id: impl Into<ElementId>, icon: IconName, label: impl Into<SharedString>) -> Button {
    sized(look(Button::new(id), Kind::Primary), Some(label.into()), Some(icon), false, Ctl::Normal)
}

/// The primary button (one a view): the `t1` fill, `bg0` text, hover white.
pub fn primary(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Button {
    sized(look(Button::new(id), Kind::Primary), Some(label.into()), None, false, Ctl::Normal)
}

/// Retired (DS has no green button): the primary button (a file window's Save).
pub fn success(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Button { primary(id, label) }

/// A destructive button (Delete, Remove, Stop…): the default button with a
/// `bad` label and icon, never a red fill. `armed(…)`: its second press
/// waiting, `bad` on `bad_dim`.
pub fn danger(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Button {
    sized(look(Button::new(id), Kind::Danger), Some(label.into()), None, false, Ctl::Normal)
}

/// A danger button armed (its second press waiting) or back at rest.
pub fn armed(b: Button, on: bool) -> Button { if on { look(b, Kind::Armed) } else { b } }

/// Make the looks that need the theme, and every field's still caret (call
/// once, after crundi_theme::init).
pub fn init(cx: &mut App) {
    looks::init(cx);
    code_view::code_ready(cx);
    // A window that closes drops its layers (win.rs).
    cx.on_window_closed(|cx, id| win::closed(id, cx)).detach();
}

/// The danger look on a button built elsewhere (an arm button).
pub fn danger_look(b: Button, armed_now: bool) -> Button { look(b, if armed_now { Kind::Armed } else { Kind::Danger }) }

/// The ghost button: no fill, `t2`; hover `bg3` and `t1`.
pub fn ghost(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Button {
    sized(look(Button::new(id), Kind::Ghost), Some(label.into()), None, false, Ctl::Normal)
}

/// The small button (28, 10 padding, 12/500): toolbars and rows, so an old
/// screen's bars keep their height. `kind`: its look; `icon`: before the label.
pub fn small_button(id: impl Into<ElementId>, label: impl Into<SharedString>, icon: Option<IconName>, kind: Kind) -> Button {
    sized(look(Button::new(id), kind), Some(label.into()), icon, false, Ctl::Small)
}

/// The same with one of Crundi's own icons before the words (`Ico`: Cru's
/// "Normal view" with minimize, as the web's `.ds-btn--sm` with its icon).
pub fn small_ico_button(id: impl Into<ElementId>, label: impl Into<SharedString>, icon: crundi_theme::Ico, kind: Kind) -> Button {
    small_face(id, Face { icon: Some(icon), words: label.into(), ..Default::default() }, kind)
}

/// What a small button shows (`small_face`): one of Crundi's icons (quiet in
/// `t3`, or in a colour of its own, as Mindmap's filter while it filters),
/// the words (cut short past `max`, in mono), a figure after them, and a
/// chevron where a menu opens.
#[derive(Default)]
pub struct Face { pub icon: Option<crundi_theme::Ico>, /** The icon is a quiet one. */ pub faint: bool, pub tint: Option<Hsla>, pub words: SharedString, pub mono: bool, pub n: usize, pub chevron: bool, pub max: Option<Pixels> }

/// The small button (`.ds-btn--sm`: 28, 10 in, 8 apart, its icon 14, its
/// words 12/500) with all a `Face` holds.
pub fn small_face(id: impl Into<ElementId>, f: Face, kind: Kind) -> Button {
    look(Button::new(id), kind).rounded(T::R_CTL).flex_none().h(T::H_SM).px(T::SP_10).gap(T::S_2).when_some(f.max, |b, m| b.max_w(m)).child(find::mark(f.words.clone()))
        .when_some(f.icon, |b, i| b.child(match (f.tint, f.faint) { (Some(c), _) => ico(i, T::IC).text_color(c), (None, true) => ico(i, T::IC).text_color(T::t3()), _ => ico(i, T::IC) }))
        .when(!f.words.is_empty(), |b| b.child(div().min_w_0().truncate().text_size(T::TX_META).font_weight(T::W_500).when(f.mono, |d| d.font_family(T::MONO_DS)).child(f.words)))
        .when(f.n > 0, |b| b.child(div().flex_none().text_size(T::TX_META).font_family(T::MONO_DS).when(kind != Kind::Primary, |d| d.text_color(T::t1())).child(f.n.to_string())))
        .when(f.chevron, |b| b.child(div().flex_none().text_color(T::t3()).child(ico(crundi_theme::Ico::ChevronDown, T::IC_CHEV))))
}

/// Any button of the set by its look and size: the words (or none, a square
/// of the size's height) and a kit icon before them. The named ones above
/// are this with their look; a screen that picks the look at run time (a
/// sheet's OK, Delete while a list is chosen) takes this.
pub fn btn(id: impl Into<ElementId>, label: Option<SharedString>, icon: Option<IconName>, kind: Kind, ctl: Ctl) -> Button {
    sized(look(Button::new(id), kind), label, icon, false, ctl)
}

/// A button whose face the caller draws (a sign-in provider's own mark, a
/// select-like field), in one of the set's looks; the size is the caller's
/// from the theme (`sized_text`, or its own height and padding).
pub fn face_button(id: impl Into<ElementId>, kind: Kind) -> Button { look(Button::new(id), kind) }

/// A button while its action runs ("Saving…"): the spinner in the icon's
/// place, the words after it, and it does nothing by mouse or keyboard
/// (DS › Button, busy). Draw it in the button's place, with its id.
pub fn busy(id: impl Into<ElementId>, words: impl Into<SharedString>, kind: Kind, ctl: Ctl) -> Button {
    control::busy(look(Button::new(id), kind), words.into(), ctl, looks::colours(kind).1)
}

/// An icon-only button with a tooltip (the bars' buttons): 28 square, its
/// icon 14 in `t3`; hover `bg3` and `t1`.
pub fn icon_button(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>) -> Button {
    let tip = tip.into();
    inner(sized(look(Button::new(id), Kind::Icon), None, Some(icon), false, Ctl::Normal).child(find::label_mark(tip.clone())).tooltip(tip))
}

/// The same with one of Crundi's own icons (`Ico`: Leave full screen's
/// minimize, the crop's zoom-in and zoom-out).
pub fn ico_button(id: impl Into<ElementId>, icon: crundi_theme::Ico, tip: impl Into<SharedString>) -> Button { ico_button_tint(id, icon, tip, None) }

/// `ico_button` whose icon keeps a colour of its own (Mindmap's filter while
/// it filters: the accent), at rest and hovered.
pub fn ico_button_tint(id: impl Into<ElementId>, icon: crundi_theme::Ico, tip: impl Into<SharedString>, tint: Option<Hsla>) -> Button { ico_square(id, icon, tip.into(), tint, Kind::Icon) }

fn ico_square(id: impl Into<ElementId>, icon: crundi_theme::Ico, tip: SharedString, tint: Option<Hsla>, kind: Kind) -> Button {
    let i = crate::ico(icon, T::IC);
    inner(sized(look(Button::new(id), kind), None, None, false, Ctl::Normal).child(match tint { Some(c) => i.text_color(c), None => i }).child(find::label_mark(tip.clone())).tooltip(tip))
}

/// An icon button while its action runs (the drawer's Reload while the page
/// loads): the icon turns (the capped spinner), in `t2`.
pub fn icon_button_busy(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>) -> Button {
    let tip = tip.into();
    inner(sized(look(Button::new(id), Kind::Icon), None, None, false, Ctl::Normal).child(spinner(T::IC).icon(icon).color(T::t2())).child(find::label_mark(tip.clone())).tooltip(tip))
}

/// A canvas's tool (the factory canvas's zoom and legend buttons, the flow
/// editor's `.rf-ctl`): an icon `side` square, radius 6, its icon `size`;
/// `on`, lit (`bg3`, `t1`).
pub fn canvas_tool(id: impl Into<ElementId>, icon: crundi_theme::Ico, tip: &'static str, side: Pixels, size: Pixels, on: bool) -> Button {
    look(Button::new(id), if on { Kind::Open } else { Kind::Icon }).w(side).h(side).p_0().rounded(T::R_ITEM)
        .child(div().flex().text_size(size).child(icon)).child(find::label_mark(SharedString::from(tip))).tooltip(tip)
}

/// An icon button whose face is a short word, 12/500 (a panel's Text size,
/// "Aa"): 28 square, `t3`, hover `bg3` and `t1`, as `icon_button`.
pub fn word_button(id: impl Into<ElementId>, word: impl Into<SharedString>, tip: impl Into<SharedString>) -> Button {
    let tip = tip.into();
    inner(look(Button::new(id), Kind::Icon).w(T::ICON_BTN).h(T::ICON_BTN).px(px(0.)).rounded(T::R_CTL)
        .child(div().text_size(T::TX_META).font_weight(T::W_500).line_height(relative(1.)).child(word.into()))
        .child(find::label_mark(tip.clone())).tooltip(tip))
}

/// DS › Icon button in a row (`.ds-ib--row`): 24 square, its icon 13; a
/// row's remove, a list's "…".
pub fn row_icon_button(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>) -> Button {
    let tip = tip.into();
    inner(look(Button::new(id), Kind::Icon).w(T::ICON_BTN_ROW).h(T::ICON_BTN_ROW).px(px(0.)).flex_none().rounded(T::R_CTL)
        .child(control::icon_of(icon, T::IC_ROW)).child(find::label_mark(tip.clone())).tooltip(tip))
}

/// `icon_toggle` with one of Crundi's own icons (the diff's view tools).
pub fn ico_toggle(id: impl Into<ElementId>, icon: crundi_theme::Ico, tip: impl Into<SharedString>, on: bool) -> Button {
    ico_square(id, icon, tip.into(), None, if on { Kind::IconOn } else { Kind::Icon })
}

/// An icon button that stays on while `on` (Annotate, pin): its icon `t1`.
pub fn icon_toggle(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>, on: bool) -> Button {
    let tip = tip.into();
    let b = look(Button::new(id), if on { Kind::IconOn } else { Kind::Icon });
    inner(sized(b, None, Some(icon), false, Ctl::Normal).child(find::label_mark(tip.clone())).tooltip(tip))
}

/// A text button that stays on while `on` (a device, a filter): ghost at
/// rest, `bg3` and `t1` on (the segmented control's on look).
pub fn toggle(id: impl Into<ElementId>, label: impl Into<SharedString>, on: bool) -> Button {
    sized(look(Button::new(id), if on { Kind::Open } else { Kind::Ghost }), Some(label.into()), None, false, Ctl::Normal)
}

/// Retired: `toggle` (Schedule's "This project" / "All projects").
pub fn toggled(id: impl Into<ElementId>, label: impl Into<SharedString>, on: bool) -> Button { toggle(id, label, on) }

/// A button's look by name, for buttons built elsewhere (dialogs).
pub fn variant(danger: bool) -> ButtonVariant {
    if danger { ButtonVariant::Danger } else { ButtonVariant::Primary }
}

/// Disable a button (a thin re-export, so areas need not import the trait):
/// at 40%, as every disabled control. The web fades the button as one;
/// GPUI fades each layer, which dims a filled button's words twice (its
/// words at 40% over its fill at 40%). So a button with a fill is drawn flat
/// in the colours the web's faded one shows (`looks::faded`: fill, edge and
/// words, on the card's `bg1`); a clear one (ghost, icon) fades, which is
/// the same there.
pub fn disabled(mut b: Button, off: bool) -> Button {
    if !off { return b.disabled(false); }
    let st = b.style();
    let fill = st.background.as_ref().and_then(|f| match f { Fill::Color(c) => c.as_solid() }).filter(|f| f.a > 0.01);
    let (fg, edge) = (st.text.color, st.border_color);
    match fill {
        Some(fill) => {
            let (g, o) = (T::bg1(), T::O_OFF);
            let mut b = b.bg(looks::faded(fill, g, g, o));
            if let Some(c) = fg { b = b.text_color(looks::faded(c, fill, g, o)); }
            if let Some(c) = edge { b = b.border_color(looks::faded(c, fill, g, o)); }
            b.disabled(true)
        }
        None => b.disabled(true).opacity(T::O_OFF),
    }
}

// ─── Choices ───

/// An on/off switch (settings).
pub fn switch(id: impl Into<ElementId>, on: bool, toggled: impl Fn(&bool, &mut Window, &mut App) + 'static) -> Switch {
    Switch { id: id.into(), on, disabled: false, green: false, toggled: std::rc::Rc::new(toggled) }
}

/// The switch (every dimension a token: F69); off, the track shows on a card (F67).
#[derive(IntoElement)]
pub struct Switch { id: ElementId, on: bool, disabled: bool, green: bool, toggled: std::rc::Rc<dyn Fn(&bool, &mut Window, &mut App)> }
impl gpui_component::Disableable for Switch { fn disabled(mut self, d: bool) -> Self { self.disabled = d; self } }
impl Switch {
    /// The switch's tone when on: "green" is Homepool's `.hp-sw.on` (a
    /// green-dim track, the green edge and a green thumb; F128); anything
    /// else keeps the accent.
    pub fn tone(mut self, tone: &str) -> Self { self.green = tone == "green"; self }
}
impl RenderOnce for Switch {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        // DS › Switch: 36 × 22, a 16 knob 3 in. Off: the `bg3` track with a
        // `line_2` edge inside, the knob `t3`; on: the `t1` track, the knob `bg0`
        // 14 along. (`tone("green")` is Homepool's: the `ok` track.)
        let (on, off, f, green) = (self.on, self.disabled, self.toggled, self.green);
        switch_face(on, green).id(self.id)
            .when(off, |d| d.opacity(T::O_OFF))
            .when(!off, |d| d.cursor_pointer().on_click(move |_, window, cx| f(&!on, window, cx)))
    }
}

/// The switch as drawn, nothing to press: the switch's own face, and the
/// one a menu item that is the control draws (DS › Switch: "inside a menu
/// item the row is the control and the switch is drawn").
pub fn switch_face(on: bool, green: bool) -> Div {
    let track = if green { T::ok() } else { T::t1() };
    div().relative().flex_none().w(T::SWITCH_W).h(T::SWITCH_H).rounded(T::SWITCH_H / 2.)
        .bg(if on { track } else { T::bg3() })
        .when(!on, |d| d.shadow(vec![BoxShadow { color: T::line_2(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: px(1.), inset: true }]))
        .child(div().absolute().top(T::TOGGLE_INSET).left(T::TOGGLE_INSET + if on { T::SWITCH_W - T::SWITCH_H } else { px(0.) })
            .size(T::SWITCH_KNOB).rounded_full().bg(if on { T::bg0() } else { T::t3() }))
}

/// A ticked row: the box and its label.
pub fn check(id: impl Into<ElementId>, label: impl Into<SharedString>, on: bool, toggled: impl Fn(&bool, &mut Window, &mut App) + 'static) -> Check {
    Check { id: id.into(), label: label.into(), on, disabled: false, toggled: std::rc::Rc::new(toggled) }
}

/// The checkbox (every dimension a token: F69).
#[derive(IntoElement)]
pub struct Check { id: ElementId, label: SharedString, on: bool, disabled: bool, toggled: std::rc::Rc<dyn Fn(&bool, &mut Window, &mut App)> }
impl gpui_component::Disableable for Check { fn disabled(mut self, d: bool) -> Self { self.disabled = d; self } }
impl RenderOnce for Check {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        // DS › Check: a 16 box, radius 4, a `line_2` edge; on, the `t1` fill
        // with a `bg0` tick of 12. Tab reaches it, Space or Enter flips it (a
        // click by key), and after a key the ring is round its box (ds.css
        // `.ds-check:has(:focus-visible) > .ds-check__box`).
        let (on, off, f, label) = (self.on, self.disabled, self.toggled, self.label);
        let focus = window.use_keyed_state(ElementId::from((SharedString::from(format!("{}:focus", self.id)), 0usize)), cx, |_, cx| cx.focus_handle().tab_stop(true)).read(cx).clone();
        let ring = !off && looks::key_focused(&focus, window);
        div().id(self.id).flex().items_center().gap(T::CHECK_GAP)
            .when(off, |d| d.opacity(T::O_OFF))
            .when(!off, |d| d.cursor_pointer().track_focus(&focus).on_click(move |_, window, cx| f(&!on, window, cx)))
            .child(div().relative().flex_none().child(check_box(on)).when(ring, |d| d.child(looks::ring_box(T::R_KEY))))
            // Found by its words (the driver's `find`).
            .when(!label.is_empty(), |d| d.child(find::mark(label.clone())).child(div().min_w_0().text_size(T::TX).text_color(T::t1()).child(label)))
    }
}

/// DS › Check's box alone: 16, radius 4, a `line_2` edge; on, the `t1`
/// fill with a `bg0` tick of 12 (the check's, and a form's check field).
pub fn check_box(on: bool) -> Div {
    div().flex_none().flex().items_center().justify_center().size(T::CHECKBOX).rounded(T::R_KEY).border_1()
        .border_color(if on { T::t1() } else { T::line_2() }).bg(if on { T::t1() } else { transparent_black() })
        .when(on, |d| d.text_color(T::bg0()).child(crate::icon(IconName::Check, T::IC_CHEV)))
}

/// DS › Segmented control: a `bg0` track with a `line` edge, 2 in; items 24
/// high, radius 6, 12 `t2`, the one on `bg3` and `t1`. Tab reaches the
/// chosen one; ← → move the focus, Enter or Space chooses (seg.rs).
pub fn segmented(id: &'static str, labels: &[&'static str], on: usize, pick: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    seg_of(id, labels, on, false, pick)
}

/// The same across its parent's width, the items sharing it (`flex: 1 1 0`,
/// 4 in: the secrets popover's "For how long", `.cc-sec-durs`).
pub fn segmented_full(id: &'static str, labels: &[&'static str], on: usize, pick: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    seg_of(id, labels, on, true, pick)
}

fn seg_of(id: &'static str, labels: &[&'static str], on: usize, full: bool, pick: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    let opts: Vec<SegOpt> = labels.iter().map(|l| SegOpt::new(*l)).collect();
    segmented_opts(id, &opts, on, full, pick)
}

/// One item of a segmented control with more than words (`segmented_opts`):
/// an icon 13 before them, 6 apart, and a count after them in mono `t3`
/// (ds.css `.ds-seg__ic`, `.ds-seg__n`).
#[derive(Clone, Default)]
pub struct SegOpt { pub label: SharedString, pub icon: Option<crundi_theme::Ico>, pub count: Option<SharedString> }
impl SegOpt {
    pub fn new(label: impl Into<SharedString>) -> Self { SegOpt { label: label.into(), ..Default::default() } }
    pub fn icon(mut self, i: crundi_theme::Ico) -> Self { self.icon = Some(i); self }
    pub fn count(mut self, n: impl Into<SharedString>) -> Self { self.count = Some(n.into()); self }
}

/// A segmented control whose items may have an icon and a count (the
/// factory editor's Role: Employee with the user icon, Manager with the
/// crown); `full`: across its parent's width, the items sharing it
/// (`.ds-seg--full`: width 100%, items `flex: 1 1 0`).
pub fn segmented_opts(id: &'static str, opts: &[SegOpt], on: usize, full: bool, pick: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    let pick = std::rc::Rc::new(pick);
    let n = opts.len();
    let mut d = seg::track().when(full, |d| d.w_full());
    for (i, o) in opts.iter().enumerate() {
        let it = seg::item((id, i), i == on, pick.clone(), i, n)
            .when_some(o.icon, |d, ic| d.child(div().flex().flex_none().mr(T::GAP_6 - T::S_1).child(ico(ic, T::IC_ROW))))
            .child(o.label.clone())
            .when_some(o.count.clone(), |d, c| d.child(div().ml(T::GAP_6 - T::S_1).font_family(T::MONO_DS).text_color(T::t3()).child(c)));
        let it = if full { it.flex_1().flex_basis(px(0.)).min_w_0().justify_center().px(T::S_1) } else { it };
        d = d.child(seg::keys(it, id, i, n, i == on, pick.clone()));
    }
    d
}

// ─── Text boxes ───

/// A one-line text box over an InputState (create the state once, with
/// `InputState::new(window, cx)`, and keep it in the view).
pub fn input(state: &Entity<InputState>) -> InFocus<Input> {
    // DS › Text field, the form's 32 (ds-field--32): `bg2`, a `line_2` edge,
    // radius 8 (the kit's theme gives the fill, edge, ring and placeholder
    // from the tokens). The height through Styled: the kit's own `h` is for
    // a box of many lines, and a one-line box ignored it (it came out 26).
    // The ground is `bg2`, opaque: the kit's own is a see-through tint of the
    // edge colour, darker on a page and lighter in a dialog than the web's.
    // Focused: one ring, the system's (`in_focus`), not the kit's.
    in_focus(Styled::h(Input::new(state).focus_bordered(false), T::INPUT_H).px(T::INPUT_PAD_X).text_size(T::INPUT_TEXT).rounded(T::R_CTL).bg(T::bg2()), state)
}

/// DS › Text field at its own size (`.ds-field`): 40 high, 12 in, 13; the
/// box a view's search or a jump stands in. Its icon (`prefix`), its tool or
/// keycap (`suffix`) go on as on any Input.
pub fn field(state: &Entity<InputState>) -> InFocus<Input> {
    in_focus(Styled::h(Input::new(state).focus_bordered(false), T::H_FIELD).px(T::S_3).text_size(T::TX).rounded(T::R_CTL).bg(T::bg2()), state)
}

/// Invalid (DS › Text field; ds.css `.ds-field.is-invalid`, `.ds-area.is-invalid`):
/// a text field's or an area's edge in `bad`. A select takes `.invalid(on)`.
/// Its message goes under it (`field_msg`).
pub fn invalid<E: Styled>(e: E, on: bool) -> E { if on { e.border_color(T::bad()) } else { e } }

/// The message under an invalid field: 12/1.5 `bad`, 4 below it, read out
/// as it shows (an alert to assistive technology).
pub fn field_msg(id: impl Into<ElementId>, text: impl Into<SharedString>) -> Stateful<Div> {
    let text = text.into();
    div().id(id).role(gpui::Role::Alert).aria_label(text.clone()).mt(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::bad()).child(text)
}

/// A form field's label: small, upper case, muted, wide.
pub fn field_label(text: impl Into<SharedString>) -> Div {
    // DS › Form: a field's label is 12/400 `t2` (ds.css .ds-label), as written (no capitals).
    div().text_size(T::TX_META).font_weight(T::W_400).text_color(T::t2()).child(text.into())
}

// ─── Menus ───

/// An icon button that opens a menu of choices, the current one ticked
/// (the drawer's Network and Device). `pick` runs on the view. One menu
/// control: this is `pick_menu` with fixed items.
pub fn menu_button<V: 'static>(id: &'static str, icon: IconName, tip: &'static str, items: &[&'static str], on: usize, view: WeakEntity<V>, pick: impl Fn(&mut V, usize, &mut Context<V>) + 'static) -> impl IntoElement {
    let items: Vec<&'static str> = items.to_vec();
    let pick = std::rc::Rc::new(pick);
    pick_menu(id, icon, tip, "", move || items.iter().enumerate().map(|(i, l)| PickItem { id: i.to_string(), label: (*l).into(), kind: "item", on: i == on, icon: None }).collect(),
        move |id, _, cx| { let i: usize = id.parse().unwrap_or(0); let pick = pick.clone(); let _ = view.update(cx, |v, cx| pick(v, i, cx)); })
}

/// One item of a menu: an id for the answer, its label, an icon, danger.
#[derive(Clone)]
pub struct MenuItem { pub id: &'static str, pub label: SharedString, pub icon: Option<IconName>, pub danger: bool, pub sep_before: bool }

/// A "…" button opening a menu of actions (a row's, a head's): `pick_menu`
/// with these items.
pub fn more_menu<V: 'static>(id: impl Into<ElementId>, items: Vec<MenuItem>, view: WeakEntity<V>, pick: impl Fn(&mut V, &'static str, &mut Context<V>) + 'static) -> impl IntoElement {
    let pick = std::rc::Rc::new(pick);
    let ids: Vec<&'static str> = items.iter().map(|i| i.id).collect();
    let rows = move || items.iter().map(|it| {
        let mut r = MenuRow::item(it.id, it.label.clone());
        r.icon = it.icon.clone(); r.danger = it.danger; r.sep = it.sep_before;
        r
    }).collect();
    pick_menu::PickMenu { id: id.into(), icon: IconName::Ellipsis, tip: "More".into(), tone: None, off: false, rows: std::rc::Rc::new(rows),
        pick: std::rc::Rc::new(move |id: &str, _: &mut Window, cx: &mut App| {
            let Some(item) = ids.iter().copied().find(|i| *i == id) else { return };
            let pick = pick.clone();
            let _ = view.update(cx, |v, cx| pick(v, item, cx));
        }),
        open: std::rc::Rc::new(|_, _, _| {}), end: true }
}

// ─── Labels and marks ───

/// A small coloured dot (a chat's state, the connection): DS › Status dot's
/// 6. By tone, and live: `status_dot`.
pub fn dot(color: Hsla) -> Div {
    div().flex_none().size(T::DOT_DS).rounded_full().bg(color)
}

/// A project's dot in the sidebar, by the web UI's priority (renderProjects;
/// the Slint client's ProjectDot): needs input accent, working yellow,
/// waiting sky, running green, nothing running muted.
pub fn project_dot_color(state: &str) -> Hsla {
    match state {
        "needs-input" => T::accent(),
        "working" => T::yellow(),
        "waiting" => T::sky(),
        "running" => T::green(),
        _ => T::text_muted(),
    }
}

/// The colour of an agent state (idle, working, needs-input, error, exited).
pub fn state_color(state: &str) -> Hsla {
    match state {
        "working" => T::green(),
        "needs-input" | "waiting" => T::amber(),
        "error" => T::red(),
        "exited" => T::text_muted(),
        _ => T::text_secondary(),
    }
}

/// A small tag (CHAT, PLANNING): DS › Tag.
pub fn badge(text: impl Into<SharedString>) -> Div { pill::ds_tag(text, "") }

/// Retired: a pill with mono figures (DS › Pill, mono), beside a heading.
pub fn count_pill(text: impl Into<SharedString>) -> Div {
    div().flex_none().flex().items_center().h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM).bg(T::bg3()).text_color(T::t2())
        .text_size(T::TX_META).font_family(T::MONO_DS).child(text.into())
}

/// A count on a tab or a button (the inbox, the factories): DS › Count
/// badge; "" draws nothing.
pub fn count_badge(text: impl Into<SharedString>) -> Div { pill::count(text) }

/// A state as a tag (.svc-status): DS › Tag, its words in the tone
/// (running/ok, error, warn; "accent" and "sky" are `t2`).
pub fn tag(text: impl Into<SharedString>, tone: &str) -> Div { pill::ds_tag(text, tone) }

/// Retired: a pill with an icon (the permission mode); `bad` words when `hot`.
pub fn chip(icon: IconName, label: impl Into<SharedString>, hot: bool) -> Div {
    div().flex().flex_none().items_center().gap(T::S_1).h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM).bg(T::bg3())
        .text_size(T::TX_META).text_color(if hot { T::bad() } else { T::t2() })
        .child(crate::icon(icon, T::IC_ROW))
        .child(label.into())
}

/// Retired: a pill with the state's dot (connected / offline); the shell's
/// `conn_dot` takes its place in round 3.
pub fn status_badge(label: impl Into<SharedString>, ok: bool) -> Div {
    div().flex().flex_none().items_center().gap(px(6.)).h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM).bg(T::bg3())
        .text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t2())
        .child(dot(if ok { T::ok() } else { T::bad() }))
        .child(label.into())
}

// ─── Frames ───

/// A bordered card (.svc-card, tool calls, notices).
pub fn card() -> Div {
    // DS › Card: `bg2`, a `line` edge, radius 12 (its padding 12 is the
    // caller's, as today's cards lay out their own heads).
    div().flex().flex_col().rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2())
}

/// DS › Card with its parts: a title 13/500, a body 12.5 `t2` (four lines at
/// most), a meta line 12 `t3`; padding 12. Clickable: hover `bg3`.
pub fn ds_card(id: impl Into<ElementId>, title: impl Into<SharedString>, body: impl Into<SharedString>, meta: impl Into<SharedString>) -> Stateful<Div> {
    let (body, meta): (SharedString, SharedString) = (body.into(), meta.into());
    div().id(id).flex().flex_col().p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2())
        .child(div().text_size(T::TX).line_height(relative(1.45)).font_weight(T::W_500).text_color(T::t1()).child(title.into()))
        .when(!body.is_empty(), |d| d.child(div().mt(px(6.)).text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).line_clamp(4).child(body)))
        .when(!meta.is_empty(), |d| d.child(div().mt(T::S_3).text_size(T::TX_META).text_color(T::t3()).child(meta)))
}

/// A workbench pane: the frame, its head, then the body filling the rest.
pub fn panel(head: impl IntoElement, body: impl IntoElement) -> Div {
    panel_box().child(head).child(div().flex().flex_col().flex_1().min_h_0().child(body))
}

/// The panel's frame alone (a column: its head, then its body, given by the
/// caller as one flex child that takes the rest: `flex_1().min_h_0()`), for
/// the workbench, which draws every pane on every frame and so spends no
/// element it does not need.
pub fn panel_box() -> Div {
    div()
        .flex().flex_col().size_full().min_h_0().min_w_0()
        .bg(T::bg_secondary()).border_1().border_color(T::border()).rounded(T::R_CARD)
        .overflow_hidden()
}

/// A pane's head: its state dot, the title, then whatever goes on the right
/// (add the buttons as children).
pub fn pane_head(state: &str, title: impl Into<SharedString>) -> Div {
    div()
        .flex().items_center().gap(T::SP_8).h(T::PANE_HEAD).px(T::SP_10).flex_none()
        .border_b_1().border_color(T::border())
        .child(dot(state_color(state)))
        .child(div().flex_1().min_w_0().font_weight(T::W_SEMIBOLD).text_size(T::TEXT_13).text_color(T::text()).truncate().child(title.into()))
}

/// A bar of controls (the address bar, a panel's toolbar).
pub fn toolbar() -> Div {
    div().flex().flex_none().items_center().gap(T::SP_6).px(T::SP_8).py(T::SP_6).border_b_1().border_color(T::border())
}

/// A panel's title row: the title, then its actions on the right (.svc-toolbar).
pub fn title_bar(title: impl Into<SharedString>) -> Div {
    div().flex().flex_none().items_center().gap(T::SP_8).pb(T::SP_4)
        .child(div().flex_1().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(title.into()))
}

/// A tab's page: padding and gap, scrolling (.services-panel).
pub fn page(id: impl Into<ElementId>) -> Stateful<Div> {
    div().id(id).flex().flex_col().size_full().p(T::SP_16).gap(T::SP_12).overflow_y_scroll().bg(T::bg())
}

// ─── Tabs ───

/// A row of tabs (the drawer's): tabs sit on its bottom edge. The project
/// tab bar's height (TABBAR_H, its border inside it), so the two bars' lines
/// run straight across the drawer's divider.
pub fn tab_row() -> Div {
    div().flex().flex_none().items_end().gap(T::SP_2).px(T::SP_6).pt(T::SP_4).h(T::TABBAR_H).bg(T::bg()).border_b_1().border_color(T::border())
}

/// One tab in a tab row; the active one joins the area below it.
pub fn tab(title: impl Into<SharedString>, on: bool) -> Div { tab_with(None, title, on, false) }

/// A tab with something before its title (the drawer's network badge), its
/// title dimmed and in italics while `asleep` (.brd-tab.sleeping .brd-t).
pub fn tab_with(lead: Option<AnyElement>, title: impl Into<SharedString>, on: bool, asleep: bool) -> Div {
    let d = div().flex().items_center().gap(T::SP_6).h(T::CONTROL_SM).min_w(T::SP_48 + T::SP_16).max_w(T::DRAWER_TAB_MAX).pl(T::SP_10).pr(T::SP_6)
        .rounded_t(T::R_CONTROL).text_size(T::TEXT_11)
        .when_some(lead, |d, l| d.child(l))
        .child(div().flex_1().min_w_0().truncate().when(asleep, |t| t.opacity(0.5).italic()).child(title.into()));
    // The one not chosen lights under the pointer (.brd-tab:hover).
    if on { d.bg(T::bg_secondary()).border_1().border_b_0().border_color(T::border()).text_color(T::text()) } else { d.text_color(T::text_secondary()).cursor_pointer().hover(|s| s.bg(T::bg_tertiary())) }
}

/// A project-bar tab (DS › Tabs, ds.css `.ds-tab`): 28 high, 10 in, its
/// icon 15 and label 13 8 apart, radius 8, `t2` with a `t3` icon; hover
/// `bg2` and `t1`; the active one `bg3` and `t1`, its icon `t1`.
pub fn nav_tab(icon: IconName, label: impl Into<SharedString>, on: bool) -> Div {
    let label = label.into();
    // (Its words for Cru's highlight, as the web finds a tab's text.)
    div().relative().flex().flex_none().items_center().gap(T::S_2).h(T::H_SM).px(T::S_2 + px(2.)).rounded(T::R_CTL)
        .text_size(T::TX).line_height(relative(1.)).whitespace_nowrap()
        .map(|d| if on { d.bg(T::bg3()).text_color(T::t1()) } else { d.text_color(T::t2()).hover(|s| s.bg(T::bg2()).text_color(T::t1())) })
        .child(div().flex_none().flex().items_center().text_color(if on { T::t1() } else { T::t3() }).child(crate::icon(icon, T::TAB_IC)))
        .child(label.clone())
        .child(crate::find::mark(label))
}

// ─── The sidebar ───

/// A full-width button with a dashed border (+ Add project).
pub fn dashed_button(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Stateful<Div> {
    div().id(id).flex().items_center().justify_center().h(T::CONTROL).rounded(T::R_CONTROL).border_1().border_dashed()
        .border_color(T::border()).text_color(T::text_muted()).cursor_pointer().hover(|d| d.bg(T::accent_dim()).text_color(T::accent_hover())).child(label.into())
}

/// A full-width outlined button with an icon (Inbox).
pub fn outline_button(id: impl Into<ElementId>, icon: IconName, label: impl Into<SharedString>) -> Stateful<Div> {
    let label: SharedString = label.into();
    div().id(id).flex().items_center().justify_center().gap(T::SP_8).h(T::CONTROL).rounded(T::R_CONTROL).border_1()
        .border_color(T::border_subtle()).text_color(T::text_muted()).cursor_pointer().hover(|d| d.bg(T::bg_hover()))
        .child(icon).child(find::mark(label.clone())).child(label)
}

// ─── States ───

/// Nothing to show: a line (and a hint), centred.
pub fn empty(text: impl Into<SharedString>) -> Div {
    div().flex().flex_col().flex_1().items_center().justify_center().gap(T::SP_12).p(T::SP_24)
        .text_size(T::TEXT_14).text_color(T::text_muted()).child(text.into())
}

/// Nothing to show, with its picture (the web's `.services-empty`: the icon
/// faint and large over the line).
pub fn empty_icon(icon: IconName, text: impl Into<SharedString>) -> Div {
    div().flex().flex_col().flex_1().items_center().justify_center().gap(T::SP_12).p(T::SP_24)
        .text_size(T::TEXT_14).text_color(T::text_muted())
        .child(div().flex().opacity(0.4).child(icon_of(icon, T::SP_40)))
        .child(text.into())
}

/// A recessed group of fields inside a form (the web's `.sm-cond`: the
/// tertiary ground, a subtle border, small corners), its children wrapping.
pub fn inset() -> Div {
    div().flex().flex_wrap().items_center().gap(T::SP_6).px(T::SP_8 + px(1.)).py(T::SP_6 + px(1.)).rounded(T::R_CONTROL)
        .border_1().border_color(T::border_subtle()).bg(T::bg_tertiary())
}

/// A load that failed: the server's words in red, and Retry.
pub fn error_state(id: impl Into<ElementId>, text: impl Into<SharedString>, retry: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Div {
    div().flex().flex_col().flex_1().items_center().justify_center().gap(T::SP_12).p(T::SP_24)
        .child(div().text_size(T::TEXT_13).text_color(T::red()).child(text.into()))
        .child(button(id, "Retry").on_click(retry))
}

/// Loading: the spinner and a muted line.
pub fn loading(text: impl Into<SharedString>) -> Div {
    div().flex().items_center().justify_center().gap(T::SP_8).p(T::SP_24)
        .child(spinner::spinner(T::SPINNER))
        .child(div().text_size(T::TEXT_13).text_color(T::text_muted()).child(text.into()))
}

/// The browser itself starting (the browser host, before any page can
/// load), over every surface that waits for it: opaque on the surface's own
/// ground, a centred spinner and "Starting the browser…"; after about 10 s
/// (`slow`) a second line. Its start failed (`error`): the error state, with
/// Retry.
pub fn browser_booting(ground: Hsla, slow: bool, error: Option<SharedString>, retry: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Stateful<Div> {
    // Opaque, and taking the pointer: nothing under it is pressed while it shows.
    let d = div().id("browser-booting").absolute().inset_0().flex().flex_col().bg(ground).occlude();
    match error {
        Some(e) => d.child(error_state("browser-boot-retry", e, retry)),
        None => d.items_center().justify_center().gap(T::SP_12).p(T::SP_24)
            .child(spinner::spinner(T::SPINNER))
            .child(div().text_size(T::TEXT_13).text_color(T::text_muted()).child("Starting the browser\u{2026}"))
            .when(slow, |d| d.child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("This can take a moment the first time."))),
    }
}

/// A web page whose browser stopped (its page process, or the whole
/// browser host, crashed): the words and Reload, over the page's place.
pub fn page_crashed(id: impl Into<ElementId>, reload: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Div {
    div().absolute().inset_0().flex().flex_col().items_center().justify_center().gap(T::SP_12).p(T::SP_24).bg(T::bg())
        .child(div().text_color(T::text_muted()).child(icon(IconName::TriangleAlert, T::ICON_LG)))
        .child(div().text_size(T::TEXT_13).text_color(T::text_secondary()).child("This page crashed"))
        .child(icon_label_button(id, IconName::RotateCcw, "Reload").on_click(reload))
}

/// A line over a web page's place, centred and muted, the page still
/// under it and taking the pointer (the drawer's .brd-diag: a load that
/// failed, a page that crashed).
pub fn page_message(text: impl Into<SharedString>) -> Div {
    div().absolute().inset_0().flex().flex_col().items_center().justify_center().p(T::SP_24)
        .child(div().text_center().text_size(T::TEXT_13).text_color(T::text_muted()).child(text.into()))
}

/// A web page on its way (the browser starting, the first frame not in
/// yet): a quiet spinner over the page's place.
pub fn page_loading() -> Div {
    div().absolute().inset_0().flex().items_center().justify_center()
        .child(spinner(T::SPINNER))
}

// ─── Lists ───

/// A list row (.file-item): icon, title, an optional second line, meta on
/// the right; hover and selected. Add a "…" (more_menu) as a child.
pub fn list_row(id: impl Into<ElementId>, icon: IconName, title: impl Into<SharedString>, sub: impl Into<SharedString>, meta: impl Into<SharedString>, selected: bool) -> Stateful<Div> {
    // DS › Row: 32 (taller with a second line), gap 8, padding 0 8, radius
    // 8, the icon 13 `t3`, the value 12 `t3` on the right; hover `bg2`,
    // selected `bg3`.
    let sub: SharedString = sub.into();
    let meta: SharedString = meta.into();
    div().id(id).flex().items_center().gap(T::S_2).min_h(T::H_CTL).px(T::S_2).rounded(T::R_CTL).cursor_pointer()
        .when(selected, |d| d.bg(T::bg3())).when(!selected, |d| d.hover(|d| d.bg(T::bg2())))
        .child(div().flex().text_color(T::t3()).child(crate::icon(icon, T::IC_ROW)))
        .child(div().flex().flex_col().flex_1().min_w_0()
            .child(div().text_size(T::TX).text_color(T::t1()).truncate().child(title.into()))
            .when(!sub.is_empty(), |d| d.child(div().text_size(T::TX_META).text_color(T::t2()).truncate().child(sub))))
        .when(!meta.is_empty(), |d| d.child(div().flex_none().text_size(T::TX_META).text_color(T::t3()).child(meta)))
}

/// DS › Row in one line: the icon, the name, a second part in `t2`, the
/// value; `small`: 28 high; on `bg3`. Only drawn: a row that cannot be
/// pressed shows no hover (`pressable_row` for one that can).
pub fn row(id: impl Into<ElementId>, icon: Option<IconName>, name: impl Into<SharedString>, sub: impl Into<SharedString>, value: impl Into<SharedString>, on: bool, small: bool) -> Stateful<Div> {
    let (sub, value): (SharedString, SharedString) = (sub.into(), value.into());
    div().id(id).flex().items_center().gap(T::S_2).h(if small { T::H_SM } else { T::H_CTL }).px(T::S_2).rounded(T::R_CTL).text_size(T::TX)
        .when(on, |d| d.bg(T::bg3()))
        .when_some(icon, |d, i| d.child(div().flex().text_color(T::t3()).child(crate::icon(i, T::IC_ROW))))
        .child(div().min_w_0().truncate().text_color(T::t1()).child(name.into()))
        .when(!sub.is_empty(), |d| d.child(div().flex_1().min_w_0().truncate().text_size(T::TX_META).text_color(T::t2()).child(sub)))
        .when(!value.is_empty(), |d| d.child(div().flex_none().ml_auto().text_size(T::TX_META).text_color(T::t3()).child(value)))
}

/// `row` to press (its `on_click` added by the caller): the pointer, hover
/// `bg2` unless on, the ring inside under the keys.
pub fn pressable_row(id: impl Into<ElementId>, icon: Option<IconName>, name: impl Into<SharedString>, sub: impl Into<SharedString>, value: impl Into<SharedString>, on: bool, small: bool) -> Stateful<Div> {
    pressable(row(id, icon, name, sub, value, on, small), on)
}

/// A row made pressable (`pressable_row`'s look on any of the rows here).
pub fn pressable(d: Stateful<Div>, on: bool) -> Stateful<Div> {
    d.cursor_pointer().when(!on, |d| d.hover(|d| d.bg(T::bg2()))).focus_visible(|s| s.shadow(part::ring_in()))
}

/// `row` with its name dimmed (`t3`: a widget already open in this place)
/// and a tag before its value (a widget waiting for approval).
pub fn row_tagged(id: impl Into<ElementId>, icon: Option<IconName>, name: impl Into<SharedString>, dim: bool, tag: Option<AnyElement>, value: impl Into<SharedString>, small: bool) -> Stateful<Div> {
    let (value, tagged): (SharedString, bool) = (value.into(), tag.is_some());
    div().id(id).flex().flex_none().items_center().gap(T::S_2).h(if small { T::H_SM } else { T::H_CTL }).px(T::S_2).rounded(T::R_CTL).text_size(T::TX)
        .when_some(icon, |d, i| d.child(div().flex().text_color(T::t3()).child(crate::icon(i, T::IC_ROW))))
        .child(div().flex_shrink(1.).min_w_0().truncate().text_color(if dim { T::t3() } else { T::t1() }).child(name.into()))
        .when_some(tag, |d, t| d.child(div().flex_none().ml_auto().child(t)))
        .when(!value.is_empty(), |d| d.child(div().flex_none().when(!tagged, |d| d.ml_auto()).text_size(T::TX_META).text_color(T::t3()).child(value)))
}

/// `list_row` with no icon, its second line in the monospace face (an
/// address): the browser drawer's history rows (.brd-hrow: the title, the
/// address under it, how long ago on the right) and the address bar's
/// suggestions (the <datalist>'s rows). Added by Desktop.
pub fn address_row(id: impl Into<ElementId>, title: impl Into<SharedString>, url: impl Into<SharedString>, meta: impl Into<SharedString>) -> Stateful<Div> {
    let url: SharedString = url.into();
    let meta: SharedString = meta.into();
    div().id(id).flex().items_center().gap(T::SP_10).min_h(T::CONTROL).px(T::SP_4).py(T::SP_6).rounded(T::R_CONTROL).cursor_pointer()
        .hover(|d| d.bg(T::bg_hover()))
        .child(div().flex().flex_col().flex_1().min_w_0()
            .child(div().text_size(T::TEXT_13).text_color(T::text()).truncate().child(title.into()))
            .when(!url.is_empty(), |d| d.child(div().text_size(T::TEXT_11).font_family(T::MONO).text_color(T::text_muted()).truncate().child(url))))
        .when(!meta.is_empty(), |d| d.child(div().flex_none().text_size(T::TEXT_11).text_color(T::text_muted()).child(meta)))
}

// ─── Dialogs and toasts ───

/// What a confirm says: its title, its words, the action's label, and
/// whether the action is destructive (red).
pub struct Confirm { pub title: SharedString, pub message: SharedString, pub ok: SharedString, pub danger: bool }

/// Ask first (the web's confirm()): `on_ok` runs on OK; Cancel, Esc or the
/// scrim close it. The ask layer's confirm (one confirm for the whole
/// window: the shell draws the layer; the driver reads and answers it
/// through ask_props / ask_answer).
pub fn confirm(window: &mut Window, cx: &mut App, c: Confirm, on_ok: impl Fn(&mut Window, &mut App) + 'static) {
    ask_confirm(window, cx, Ask { title: c.title, message: c.message, ok: c.ok, danger: c.danger, ..Default::default() },
        move |ok, w, cx| if ok { on_ok(w, cx) });
}

/// Close the dialog on top (the test driver's Cancel, Esc).
pub fn close_dialog(window: &mut Window, cx: &mut App) { if !modal::close(window, cx) { window.close_dialog(cx); } }

/// A dialog is open.
pub fn dialog_open(window: &mut Window, cx: &mut App) -> bool { modal::modal_open(cx) || !ask_props(cx).is_null() || window.has_active_dialog(cx) }

/// The toast, top right: info, error or success.
/// The toast on show, as long as it shows (the Slint client's 3.5 s): the
/// one record of it, for the test driver's "toast" prop.
#[derive(Default)]
struct LastToast(Option<(SharedString, std::time::Instant, WindowId)>);
impl Global for LastToast {}

fn toast_shown(cx: &App) -> Option<(SharedString, WindowId)> {
    cx.try_global::<LastToast>().and_then(|t| t.0.clone())
        .filter(|(_, at, _)| at.elapsed() < std::time::Duration::from_millis(3500)).map(|(t, _, w)| (t, w))
}

pub fn toast_text(cx: &App) -> SharedString { toast_shown(cx).map(|(t, _)| t).unwrap_or_default() }

/// The window the toast on show is in (the driver's "toast" of each window).
pub fn toast_window(cx: &App) -> Option<WindowId> { toast_shown(cx).map(|(_, w)| w) }

pub fn toast(window: &mut Window, cx: &mut App, text: impl Into<SharedString>, kind: Toast) {
    let text: SharedString = text.into();
    cx.set_global(LastToast(Some((text.clone(), std::time::Instant::now(), window.window_handle().window_id()))));
    // One toast at a time, as the web's: a new one replaces the one on show (in that window).
    toast::show_in(win::slot(window, cx), cx, text, kind);
}

/// Take every toast down (an error that an action has since answered, as a
/// right PIN after a wrong one).
pub fn clear_toasts(window: &mut Window, cx: &mut App) {
    cx.set_global(LastToast(None));
    toast::clear_in(win::slot(window, cx), cx);
}

// ─── Dividers ───

/// The draggable divider between two parts (the drawer's): the accent while
/// dragged or hovered.
pub fn divider(id: impl Into<ElementId>, dragging: bool) -> Stateful<Div> {
    div().id(id).flex_none().w(T::DIVIDER).h_full().cursor_col_resize()
        .bg(if dragging { T::accent() } else { T::border() })
        .hover(|d| d.bg(T::accent()))
}

/// A hairline between rows or sections.
pub fn rule() -> Div {
    div().flex_none().h(px(1.)).w_full().bg(T::border_subtle())
}
