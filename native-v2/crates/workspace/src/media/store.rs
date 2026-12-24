//! The list and its pictures: what is read from the server, and which of it is on show.

use super::*;

pub fn list_url(scope: &str, kind: &str, project: &str) -> String {
    let mut p: Vec<String> = vec![];
    if scope == "project" && !project.is_empty() { p.push(format!("project={}", crate::enc(project))); p.push("includeGeneral=1".into()); }
    if kind != "all" && !kind.is_empty() { p.push(format!("kind={kind}")); }
    format!("/api/media/list?{}", p.join("&"))
}

/// The search (mediaFilter): name, link label, project, extension, kind.
pub fn matches(it: &Value, q: &str) -> bool {
    let q = q.trim().to_lowercase();
    q.is_empty() || ["originalName", "linkLabel", "projectName", "ext", "kind"].iter().any(|k| s(it, k).to_lowercase().contains(&q))
}

/// A card's link line word (mediaLinkSubHtml): Idea / Subtask / Task.
pub fn link_word(it: &Value) -> String {
    match it.get("link").filter(|l| !l.is_null()).map(|l| s(l, "type")) {
        None => String::new(),
        Some(t) if t == "node" => "Idea".into(),
        Some(t) if t == "todo" => "Subtask".into(),
        Some(_) => "Task".into(),
    }
}

impl MediaView {
    pub fn shown(&self) -> Vec<Value> { self.items.iter().filter(|it| matches(it, &self.q)).cloned().collect() }

    /// GET the list for the scope and kind; a failed load says so (Retry).
    /// The project changed (redesign-8-2.md 7.4): the list of the one left put
    /// away (its kind with it), the new one's taken back and drawn at once;
    /// then it is read again. (All projects' list is the same for all.)
    pub fn switched(&mut self, kept: &crundi_shell::keep::Kept<(String, Vec<Value>)>, cx: &mut Context<Self>) {
        if self.scope == "project" {
            let left = self.project.clone();
            if self.state == "ok" && !left.is_empty() { kept.put(&left, (self.kind.clone(), std::mem::take(&mut self.items))); }
            match kept.take(&crundi_shell::project(cx)).filter(|(k, _)| *k == self.kind) {
                Some((_, items)) => { self.items = items; self.state = "ok".into(); self.thumbs_wanted(cx); }
                // (Never the project left's pictures under the new one's name.)
                None => { self.items.clear(); self.state = "loading".into(); }
            }
            self.derive(cx);
        }
        self.load(cx);
    }

    pub fn load(&mut self, cx: &mut Context<Self>) {
        let project = crundi_shell::project(cx);
        if project.is_empty() && self.scope == "project" { self.scope = "all".into(); }
        self.project = project.clone();
        let path = list_url(&self.scope, &self.kind, &project);
        let me = cx.entity().downgrade();
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let _ = me.update(cx, |m, cx| {
                match r {
                    Ok(v) if v.get("ok").is_some_and(truthy) => { m.items = v.get("items").and_then(|i| i.as_array()).cloned().unwrap_or_default(); m.state = "ok".into(); m.err.clear(); }
                    // A failed list is an empty one (fetchMedia), its reason kept for the driver.
                    Ok(v) => { m.items.clear(); m.state = "ok".into(); m.err = s(&v, "error"); }
                    Err(e) => { m.items.clear(); m.state = "ok".into(); m.err = e.to_string(); }
                }
                m.thumbs_wanted(cx);
                m.derive(cx);
            });
        });
    }

    /// Each picture's thumbnail, fetched once.
    pub(super) fn thumbs_wanted(&mut self, cx: &mut Context<Self>) {
        let want: Vec<(String, String)> = self.items.iter().filter(|it| s(it, "kind") == "image").map(|it| (s(it, "id"), s(it, "ext"))).filter(|(id, _)| !self.thumbs.contains_key(id)).collect();
        for (id, ext) in want {
            self.thumbs.insert(id.clone(), None);
            let Some(api) = crundi_shell::api(cx) else { return };
            let path = format!("/api/media/raw/{}", crate::enc(&id));
            let format = match ext.trim_start_matches('.').to_ascii_lowercase().as_str() { "jpg" | "jpeg" => ImageFormat::Jpeg, "gif" => ImageFormat::Gif, "webp" => ImageFormat::Webp, "svg" => ImageFormat::Svg, "bmp" => ImageFormat::Bmp, "ico" => ImageFormat::Ico, _ => ImageFormat::Png };
            let me = cx.entity().downgrade();
            crundi_shell::run(cx, move || match api.get_bytes(&path) { Ok((200, b)) => Some(b), _ => None }, move |b, cx| {
                if let Some(b) = b { let _ = me.update(cx, |m, cx| {
                    let img = Arc::new(Image::from_bytes(format, b));
                    m.lightbox.update(cx, |l, cx| if l.id == id && l.img.is_none() { l.img = Some(img.clone()); cx.notify(); });
                    m.thumbs.insert(id, Some(img));
                    cx.notify();
                }); }
            });
        }
    }
}
