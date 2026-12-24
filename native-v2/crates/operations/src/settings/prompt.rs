//! System prompt: everywhere, and just the open project's.

use super::{kit::*, pages::PageView};
use crundi_theme::T;
use crundi_widgets::{self as w, TextareaState};
use gpui::*;
use serde_json::{json, Value};
use std::collections::HashMap;

const HINTS: [&str; 2] = ["Prefer small commits. Ask before installing anything globally.", "This repo deploys on merge to main. Never push directly."];

pub fn make(window: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let boxes = HINTS.map(|h| cx.new(|cx| TextareaState::new(window, cx).rows(7).placeholder(h)));
    held(cx, |cx| Prompt { base: Base::new(), at: boxes.each_ref().map(|b| Typed::area(b.clone(), cx)), boxes, max: 8000, alias: "".into(), name: "".into(), kept: HashMap::new(), saving: false })
}

struct Prompt {
    base: Base,
    boxes: [Entity<TextareaState>; 2],
    /// Everywhere, and this project's.
    at: [Typed; 2],
    max: usize,
    /// The project whose words the second box holds ("" for none).
    alias: String,
    name: String,
    /// A project's words as they were saved here, until the list of projects has them.
    kept: HashMap<String, String>,
    saving: bool,
}

/// How long it is, as the server counts it (JavaScript's own `length`).
fn len(v: &str) -> usize { v.encode_utf16().count() }
/// "9 of 8000", and how much of it is too much.
fn count(n: usize, max: usize) -> (String, usize) { let over = n.saturating_sub(max); (if over > 0 { format!("{n} of {max}, {over} too long") } else { format!("{n} of {max}") }, over) }

impl Prompt {
    /// The open project's box, unless something is typed in the one that is here.
    fn show_project(&mut self, cx: &mut Context<Self>) {
        if self.at[1].touched(cx) || self.saving { return; }
        let alias = crundi_shell::try_stores(cx).map(|_| crundi_shell::project(cx)).unwrap_or_default();
        let p = crate::compat::session::get(cx).projects.iter().find(|p| s(p, "alias") == alias && !alias.is_empty()).cloned();
        self.name = p.as_ref().map(|p| s(p, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| alias.clone());
        self.alias = if p.is_some() { alias } else { "".into() };
        let words = self.kept.get(&self.alias).cloned().unwrap_or_else(|| p.map(|p| s(&p, "systemPrompt")).unwrap_or_default());
        self.at[1].fill(&words, cx);
        cx.notify();
    }
    fn over(&self, i: usize, cx: &App) -> usize { count(len(&self.at[i].value(cx)), self.max).1 }
}

impl Body for Prompt {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) {
        read(self, cx, |api| meant(api.get("/api/settings")), |p, d, cx| {
            p.max = d["systemPromptMax"].as_u64().filter(|n| *n > 0).unwrap_or(8000) as usize;
            p.at[0].fill(&s(&d, "systemPrompt"), cx);
            p.show_project(cx);
        });
    }
    fn dirty(&self, cx: &App) -> bool { self.at.iter().any(|t| t.touched(cx)) }
    fn forget(&mut self, cx: &mut Context<Self>) { for t in &self.at { t.back(cx); } self.base.stale(); }
    /// What is typed for a project stays its own: the box moves on once it is saved or left.
    fn project(&mut self, _: &str, cx: &mut Context<Self>) { if self.base.got { self.show_project(cx); } }
    fn save(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if self.saving || !self.base.got { return; }
        let (all, one, alias, me) = (self.at[0].value(cx), self.at[1].value(cx), self.alias.clone(), cx.weak_entity());
        if (0..2).any(|i| self.over(i, cx) > 0) { return toast_error(cx, &format!("Not saved: a prompt has at most {} characters", self.max)); }
        self.saving = true;
        cx.notify();
        let (all1, one1, alias1) = (all.clone(), one.clone(), alias.clone());
        go(cx, move |api| {
            meant(api.post("/api/settings", &json!({ "systemPrompt": all1 })))?;
            // (Everywhere's is saved then, whatever comes of the project's.)
            Ok(if alias1.is_empty() { Ok(Value::Null) } else { meant(api.post("/api/projects/system-prompt", &json!({ "project": alias1, "text": one1 }))) })
        }, move |r, cx| { let _ = me.update(cx, |p, cx| {
            p.saving = false;
            if r.is_ok() { p.at[0].saved(&all); }
            match r.and_then(|r| r) {
                Ok(_) => {
                    if !alias.is_empty() { p.at[1].saved(&one); p.kept.insert(alias, one); }
                    toast_ok(cx, "Saved. New chats start with it.");
                    p.show_project(cx);
                }
                Err(e) => toast_error(cx, &format!("Not saved: {}", why(&e))),
            }
            cx.notify();
        }); });
    }
    fn foot(&mut self, _: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> { vec![save_button("settings-save-prompt", self.saving, cx)] }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match (name, args) {
            ("field", [k, v, ..]) if k == "sysprompt" || k == "proj-sysprompt" => { self.at[(k == "proj-sysprompt") as usize].set(v, window, cx); cx.notify(); }
            ("save-prompts", _) => self.save(window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, cx: &App) -> Value {
        let n = |i: usize| count(len(&self.at[i].value(cx)), self.max).0;
        json!({ "all": self.at[0].value(cx), "count": n(0), "project": if self.alias.is_empty() { "" } else { &self.name }, "projectText": self.at[1].value(cx), "projectCount": n(1), "saving": self.saving })
    }
}

impl Render for Prompt {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-prompt");
        page(self, "settings-prompt-col", "the system prompt", || {
            let area = |i: usize, id: &'static str, title: String, note: &'static str| {
                let (text, over) = count(len(&self.at[i].value(cx)), self.max);
                part(id, title, w::invalid(w::textarea(&self.boxes[i]), over > 0), note).right(div().text_size(T::TX_META).text_color(if over > 0 { T::bad() } else { T::t3() }).child(text)).into_any_element()
            };
            vec![
                area(0, "settings-prompt-all", "Everywhere".into(), ""),
                if self.alias.is_empty() { words("Open a project to give it a prompt of its own.").into_any_element() } else { area(1, "settings-prompt-one", format!("Just {}", self.name), "Read last, so it wins where the two disagree.") },
                words("Added to every chat and terminal that starts from now on: one already open keeps the words it began with. Scheduled jobs do not get it, so an edit here cannot change what runs unattended.").into_any_element(),
            ]
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    #[::core::prelude::v1::test]
    fn too_long_is_said() {
        assert_eq!(super::count(super::len("Be brief."), 8000), ("9 of 8000".into(), 0));
        assert_eq!(super::count(8003, 8000), ("8003 of 8000, 3 too long".into(), 3));
        assert_eq!(super::len("a\u{1f600}"), 3, "as the server counts it");
    }
}
