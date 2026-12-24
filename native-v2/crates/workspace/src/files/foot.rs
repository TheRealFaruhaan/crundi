//! The bands under the list: what could not go up or come down, what is on its way, and what is chosen or waits to be put
//! somewhere (F3, F5, F6). A view of its own: a share that grows draws this and nothing else.

use super::{menus, store::*, transfers::{share_words, State}, *};
use crundi_core::files as rules;
use crundi_theme::Ico;

pub struct Foot { store: Entity<FilesStore>, _sub: Subscription }

impl Foot {
    pub fn new(store: &Entity<FilesStore>, cx: &mut Context<Self>) -> Self { Foot { _sub: cx.subscribe(store, |_, _, _: &Part, cx| cx.notify()), store: store.clone() } }
}

/// One that goes: its name, size, share, how many wait after it.
struct Going { name: String, size: i64, share: f32, left: usize }

fn failed(key: String, name: &str, why: &str, again: impl Fn(&mut App) + 'static, forget: impl Fn(&mut App) + 'static) -> AnyElement {
    w::foot_band(ElementId::Name(key.into()), Ico::AlertCircle, name.to_string()).tone("bad").words(why.to_string()).foot()
        .action(w::small_button("retry", "Retry", None, w::Kind::Default).on_click(move |_, _, cx| again(cx)))
        .action(w::icon_button("forget", IconName::X, format!("Forget {name}")).on_click(move |_, _, cx| forget(cx))).into_any_element()
}

fn going(key: &'static str, icon: Ico, g: Going, off: impl Fn(&mut App) + 'static) -> AnyElement {
    w::foot_band(key, icon, g.name).words(share_words(g.share, g.size, g.left)).at(g.share).foot()
        .action(w::small_button("cancel", if g.left > 0 { "Cancel all" } else { "Cancel" }, None, w::Kind::Ghost).on_click(move |_, _, cx| off(cx))).into_any_element()
}

impl Render for Foot {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files-foot");
        let st = &self.store;
        let s = st.read(cx);
        let mut out: Vec<AnyElement> = vec![];
        let on = |f: fn(&mut FilesStore, u64, &mut Context<FilesStore>), id: u64| { let st = st.clone(); move |cx: &mut App| st.update(cx, |s, cx| f(s, id, cx)) };
        for u in &s.ups { if let State::Failed(why) = &u.state { out.push(failed(format!("up-{}", u.id), &u.name, why, on(FilesStore::up_again, u.id), on(FilesStore::up_forget, u.id))); } }
        for d in &s.downs { if let State::Failed(why) = &d.state { out.push(failed(format!("down-{}", d.id), &d.name, why, on(FilesStore::down_again, d.id), on(FilesStore::down_forget, d.id))); } }
        if let Some(u) = s.ups.iter().find(|u| u.state == State::Run) {
            let g = Going { name: u.name.clone(), size: u.size, share: u.way.share(), left: s.ups.iter().filter(|u| u.state == State::Wait).count() };
            out.push(going("up", Ico::Upload, g, { let st = st.clone(); move |cx| st.update(cx, |s, cx| s.ups_off(cx)) }));
        }
        if let Some(d) = s.downs.iter().find(|d| d.state == State::Run) {
            let g = Going { name: d.name.clone(), size: d.size, share: d.way.share(), left: s.downs.iter().filter(|d| d.state == State::Wait).count() };
            out.push(going("down", Ico::Download, g, { let st = st.clone(); move |cx| st.update(cx, |s, cx| s.downs_off(cx)) }));
        }
        let inside = s.inside();
        if s.pick || s.sel.len() > 1 {
            let chosen = s.chosen();
            let (one, files) = (chosen.first().filter(|_| chosen.len() == 1).cloned(), chosen.iter().filter(|e| !e.is_dir).map(|e| (e.path.clone(), e.size)).collect::<Vec<_>>());
            let mut b = w::foot_band("chosen", Ico::CheckSquare, format!("{} selected", s.sel.len())).foot();
            if inside {
                for (id, label, icon, cut) in [("cut", "Cut", IconName::Scissors, true), ("copy", "Copy", IconName::Copy, false)] {
                    b = b.action(w::small_button(id, label, Some(icon), w::Kind::Ghost).on_click(cx.listener(move |f, _, _, cx| f.store.update(cx, |s, cx| { let l = s.sel.clone(); s.set_clip(cut, l, cx) }))));
                }
            }
            if !files.is_empty() { b = b.action(w::icon_button("download", IconName::Download, "Download").on_click(cx.listener(move |f, _, _, cx| { let l = files.clone(); f.store.update(cx, |s, cx| { let p = s.project.clone(); s.choose(vec![], false, cx); s.download(p, l, cx) }) }))); }
            if inside {
                let can = crundi_shell::caps::has(cx, "files-rename") != Some(false);
                if let Some(e) = one.filter(|_| can) { let st = st.clone(); b = b.action(w::icon_button("rename", IconName::Pencil, "Rename\u{2026}").on_click(move |_, window, cx| menus::rename(&st, e.clone(), window, cx))); }
                if !chosen.is_empty() { let st = st.clone(); b = b.action(w::icon_button("delete", IconName::Trash, "Delete\u{2026}").text_color(T::bad()).on_click(move |_, window, cx| menus::remove(&st, chosen.clone(), window, cx))); }
            }
            out.push(b.action(w::icon_button("none", IconName::X, "Select none").on_click(cx.listener(|f, _, _, cx| f.store.update(cx, |s, cx| s.choose(vec![], false, cx))))).into_any_element());
        } else if let Some(c) = s.clip_here() {
            let (n, to) = (c.paths.len(), s.target());
            let what = if n == 1 { base_name(&c.paths[0]) } else { format!("{n} items") };
            let here = c.cut && c.paths.iter().all(|p| rules::same(rules::parent_of(p), &to));
            let second = if here { format!("Open the folder {} in", if n == 1 { "it goes" } else { "they go" }) } else { format!("from {}", s.said(rules::parent_of(&c.paths[0]))) };
            let mut b = w::foot_band("clip", if c.cut { Ico::Scissors } else { Ico::Copy }, format!("{what}{}", if c.cut { " to move" } else { " to copy" })).words(second).foot();
            if !here && inside {
                b = b.action(w::small_button("paste", if c.cut { "Move here" } else { "Copy here" }, Some(IconName::Clipboard), w::Kind::Default).tooltip(format!("Paste {what} into {}", s.said(&to)))
                    .on_click(cx.listener(|f, _, _, cx| f.store.update(cx, |s, cx| { let to = s.target(); s.paste(to, cx) }))));
            }
            out.push(b.action(w::icon_button("forget", IconName::X, if n == 1 { "Forget it" } else { "Forget them" }).on_click(cx.listener(|f, _, _, cx| f.store.update(cx, |s, cx| s.forget_clip(cx))))).into_any_element());
        }
        div().flex().flex_col().flex_none().w_full().children(out)
    }
}
