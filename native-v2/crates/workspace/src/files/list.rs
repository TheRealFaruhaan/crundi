//! Files' rows as they are drawn: a file's mark and size, the row, its drag.

use super::*;

/// A file's mark in the list (fileIcon): its short text, or an icon; its
/// colour's name (T::ws_ft), none for the muted default.
pub fn file_mark(name: &str) -> (&'static str, Option<IconName>, Option<&'static str>) {
    let base = name.to_ascii_lowercase();
    let ext = base.rfind('.').map(|i| &base[i..]).unwrap_or("");
    if base == "dockerfile" || base.starts_with("dockerfile.") { return ("", Some(IconName::Container), Some("docker")); }
    if base == ".gitignore" || base == ".gitattributes" { return ("", Some(IconName::File), Some("git")); }
    if base == "package.json" || base == "package-lock.json" { return ("npm", None, Some("npm")); }
    if base == ".env" || base.starts_with(".env.") { return ("", Some(IconName::Lock), Some("env")); }
    let t = |m: &'static str, k: &'static str| (m, None, Some(k));
    match ext {
        ".js" | ".mjs" | ".cjs" => t("JS", "js"), ".ts" => t("TS", "ts"), ".tsx" => t("TX", "ts"), ".jsx" => t("JX", "jsx"),
        ".json" => t("{}", "json"), ".html" => t("◇", "html"), ".css" => t("#", "css"), ".scss" => t("#", "scss"), ".py" => t("PY", "py"),
        ".go" => t("Go", "go"), ".rs" => t("RS", "rs"), ".java" => t("JV", "java"), ".c" => t("C", "c"), ".cpp" => t("C+", "cpp"),
        ".h" => t("H", "c"), ".sh" => t("$_", "sh"), ".ps1" => t("PS", "ps1"), ".sql" => t("DB", "sql"), ".md" => t("M↓", "md"),
        ".yaml" | ".yml" => t("YML", "yaml"), ".xml" => t("XML", "xml"), ".vue" => t("V", "vue"), ".svelte" => t("S", "svelte"),
        ".svg" => ("", Some(IconName::Image), Some("svg")),
        ".png" | ".jpg" | ".jpeg" | ".gif" | ".webp" => ("", Some(IconName::Image), None),
        ".zip" | ".tar" | ".gz" => ("", Some(IconName::Archive), None),
        ".pdf" => ("", Some(IconName::FileText), Some("pdf")), ".lock" => ("", Some(IconName::Lock), Some("lock")), ".log" => ("", Some(IconName::List), None),
        _ => ("", Some(IconName::File), None),
    }
}

/// The size column (formatFileSize): "" for none.
pub fn fmt_size(bytes: f64) -> String {
    if bytes <= 0.0 { return String::new(); }
    if bytes < 1024.0 { return format!("{} B", bytes as u64); }
    if bytes < 1024.0 * 1024.0 { return format!("{:.1} KB", bytes / 1024.0); }
    format!("{:.1} MB", bytes / (1024.0 * 1024.0))
}

/// The panel's lone line (.git-empty): an empty folder, no matches, an error.
pub(super) fn empty_line(text: impl Into<SharedString>) -> Div {
    div().w_full().flex().justify_center().px(T::SP_12).py(T::SP_20).text_size(T::TEXT_12).text_color(T::text_muted()).child(text.into())
}

impl FilesView {
    pub(super) fn row(&self, e: &Value, dir: Option<String>) -> Row {
        let path = s(e, "path");
        let name = s(e, "name");
        let is_dir = s(e, "type") == "dir";
        let (mark, icon, tone) = if is_dir { ("", Some(IconName::Folder), None) } else { file_mark(&name) };
        Row {
            cut: self.clip.as_ref().is_some_and(|c| c.op == "cut" && c.paths.contains(&path)), selected: self.selected == path,
            size: if is_dir { String::new() } else { fmt_size(e.get("size").and_then(|v| v.as_f64()).unwrap_or(0.)) },
            path, name, dir: dir.unwrap_or_default(), is_dir, up: false, mark: mark.into(), icon, tone,
        }
    }

    /// The rows on show (the folder, or the search's results) and the note / empty line.
    pub fn rows(&self) -> (Vec<Row>, String, String) {
        let mut rows = vec![];
        let (mut note, mut empty) = (String::new(), String::new());
        if let Some(r) = &self.results {
            if let Some(e) = r.get("error").and_then(|e| e.as_str()) { empty = format!("Search error: {e}"); } else {
                let list = r.get("entries").and_then(|e| e.as_array()).cloned().unwrap_or_default();
                (note, empty) = search_note(list.len(), r.get("truncated").is_some_and(truthy), r.get("gitignoreApplied").is_some_and(truthy));
                for e in &list { let rel = s(e, "rel"); rows.push(self.row(e, rel.rfind('/').map(|i| rel[..=i].to_string()))); }
            }
        } else {
            if let Some(p) = &self.parent { rows.push(Row { path: p.clone(), name: "..".into(), dir: String::new(), is_dir: true, up: true, size: String::new(), mark: String::new(), icon: Some(IconName::ArrowUp), tone: None, cut: false, selected: false }); }
            for e in &self.entries { rows.push(self.row(e, None)); }
        }
        (rows, note, empty)
    }

    /// A row's path from the project's root (the web's absProjectPath).
    pub(super) fn abs_path(&self, p: &str) -> String {
        if p.starts_with('/') || p.contains(":\\") { return p.to_string(); }
        let root = self.root.clone();
        if root.is_empty() { p.to_string() } else if p.is_empty() { root } else { format!("{root}/{}", p.trim_start_matches('/')) }
    }

    /// A row's mark: a folder yellow, a file's in its kind's colour.
    pub(super) fn mark(r: &Row) -> AnyElement {
        let tone = if r.is_dir && !r.up { T::yellow() } else { r.tone.map(T::ws_ft).unwrap_or(T::text_muted()) };
        match (&r.icon, r.mark.is_empty()) {
            (Some(icon), true) => div().text_color(tone).child(w::icon(icon.clone(), T::ICON_MD)).into_any_element(),
            _ => div().text_size(T::TEXT_10).font_weight(T::W_BOLD).font_family(T::MONO).text_color(tone).child(r.mark.clone()).into_any_element(),
        }
    }

    /// A row's look (.file-item; the dragged ghost is the row itself).
    pub(super) fn cells<E: Styled + ParentElement>(r: &Row, d: E) -> E {
        d.flex().items_center().gap(T::SP_8).h(T::CONTROL_SM).px(T::SP_12).text_size(T::TEXT_12).font_family(T::MONO)
            .child(div().flex_none().w(T::ICON_LG).flex().justify_center().child(Self::mark(r)))
            .child(div().flex().flex_1().min_w_0().items_center()
                .when(!r.dir.is_empty(), |d| d.child(div().text_color(T::text_muted()).truncate().child(r.dir.clone())))
                .child(div().text_color(T::text()).truncate().child(r.name.clone())))
            .child(div().flex_none().text_size(T::TEXT_11).text_color(T::text_muted()).child(r.size.clone()))
    }

    pub(super) fn line(&self, r: &Row, i: usize, cx: &mut Context<Self>) -> AnyElement {
        let (p1, p2, p3) = (r.path.clone(), r.path.clone(), r.path.clone());
        let abs = self.abs_path(&r.path);
        let row = div().id(("file", i)).group("file-row").w_full().cursor_pointer();
        let row = if r.up { row } else {
            let r2 = r.clone();
            w::drag_ref_row(row, if r.is_dir { "folder" } else { "file" }, &abs, r.name.clone(), self.width, move || Self::cells(&r2, div().w_full().bg(T::bg_hover())).into_any_element())
        };
        // A folder (a row or "..") takes a Files row dropped on it: move or copy.
        let row = if r.is_dir {
            let (to, name) = (r.path.clone(), if r.up { "the parent folder".to_string() } else { r.name.clone() });
            row.drag_over::<w::RefDrag>(|s, _, _, _| s.border_2().border_dashed().border_color(T::accent()).bg(T::accent_dim()))
                .on_drop(cx.listener(move |f, d: &w::RefDrag, window, cx| { cx.stop_propagation(); let at = window.mouse_position(); f.drop_on_folder(&d.value, &to, &name, at, cx); }))
        } else { row };
        let tip = if r.up { "Double-click to go up" } else { "Double-click to open. Right-click for more. Drag onto a terminal to insert its path." };
        let more_on = r.selected;
        Self::cells(r, w::tip(row, tip).flex()
            .when(r.selected, |d| d.bg(T::accent_dim()).border_l_2().border_color(T::accent())).hover(|s| s.bg(T::bg_hover()))
            .when(r.cut, |d| d.opacity(T::WS_O_CUT))
            .on_click(cx.listener(move |f, e: &ClickEvent, _, cx| { if e.click_count() >= 2 { f.open(&p1, cx) } else if f.selected != p1 { f.selected = p1.clone(); f.derive(cx); } }))
            .when(!r.up, |d| d.on_mouse_down(MouseButton::Right, cx.listener(move |f, e: &MouseDownEvent, _, cx| { cx.stop_propagation(); f.menu(&p2, e.position, cx) }))))
            .when(!r.up, |d| {
                let (at, p4) = (self.more_at.clone(), r.path.clone());
                // "More" (.fi-more): shown on the row's hover, or while it is selected.
                d.child(div().relative().flex_none().when(!more_on, |d| d.opacity(0.).group_hover("file-row", |s| s.opacity(1.)))
                    .child(w::icon_button(("file-more", i), IconName::Ellipsis, "More").on_click(cx.listener(move |f, e: &ClickEvent, _, cx| {
                        // Under the button, as the web's; the click's point if it was never laid out.
                        let at = f.more_at.borrow().get(&p3).map(|b| point(b.right() - px(4.), b.bottom() + px(2.))).unwrap_or(e.position());
                        f.menu(&p3, at, cx)
                    })))
                    .child(canvas(move |b, _, _| { at.borrow_mut().insert(p4.clone(), b); }, |_, _, _, _| {}).absolute().top_0().left_0().size_full()))
            })
            .into_any_element()
    }
}
