//! Files' search: by name, in the project.

use super::*;

/// The search's note, or its empty line.
pub fn search_note(n: usize, truncated: bool, gitignore: bool) -> (String, String) {
    if n == 0 { return (String::new(), format!("No matches{}", if gitignore { " (gitignored files are excluded)" } else { "" })); }
    (format!("{}{} match{}{}", n, if truncated { "+" } else { "" }, if n == 1 { "" } else { "es" }, if gitignore { " · gitignored files excluded" } else { "" }), String::new())
}

impl FilesView {
    /// Typing in the search box: the results 220ms after the last key.
    pub fn search(&mut self, q: &str, cx: &mut Context<Self>) {
        self.q = q.to_string();
        self.search_gen += 1;
        let g = self.search_gen;
        if q.trim().is_empty() { self.results = None; return self.derive(cx); }
        cx.spawn(async move |this: WeakEntity<FilesView>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(220)).await;
            let _ = this.update(cx, |f, cx| {
                if f.search_gen != g { return; }
                let q = f.q.trim().to_string();
                let path = format!("/api/files/search?project={}&q={}", crate::enc(&crundi_shell::project(cx)), crate::enc(&q));
                let me = cx.entity().downgrade();
                crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
                    let _ = me.update(cx, |f, cx| {
                        if f.q.trim() != q { return; }
                        f.results = Some(match r {
                            Ok(v) if v.get("ok").is_some_and(truthy) => v,
                            Ok(v) => json!({ "entries": [], "error": s(&v, "error") }),
                            Err(e) => json!({ "entries": [], "error": e }),
                        });
                        f.derive(cx);
                    });
                });
            });
        }).detach();
    }

    /// Text typed into the search box (the test driver): the box reads it.
    pub fn type_search(&mut self, q: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.search.update(cx, |st, cx| st.set_value(q.to_string(), window, cx));
        self.search(q, cx);
    }

    /// Esc in the search: it empties, the folder shows again.
    pub fn search_escape(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.search.update(cx, |st, cx| st.set_value("", window, cx));
        self.search("", cx);
    }
}
