//! The bar over the grid: Upload, the search, the kinds and the scope.

use super::*;

impl MediaView {
    pub(super) fn bar(&self, cx: &mut Context<Self>) -> Div {
        let chip = |id: &'static str, label: &'static str, on: bool| w::toggle(id, label, on);
        let has_project = !self.project.is_empty();
        // The bar wraps in a narrow pane (the web's flex-wrap): the search
        // keeps its width instead of collapsing (F86).
        w::toolbar().flex_wrap().gap(T::SP_8).px(T::SP_12).py(T::SP_10)
            .child(w::primary_icon("media-upload", IconName::Upload, "Upload").on_click(cx.listener(|m, _, _, cx| m.upload(cx))))
            .child(div().flex_none().w(T::WS_MEDIA_SEARCH).child(w::input(&self.search).font_family(T::MONO)))
            .child(chip("mk-all", "All", self.kind == "all").on_click(cx.listener(|m, _, _, cx| m.set_kind("all", cx))))
            .child(chip("mk-kanban", "Kanban", self.kind == "kanban").icon(IconName::Kanban).on_click(cx.listener(|m, _, _, cx| m.set_kind("kanban", cx))))
            .child(chip("mk-mindmap", "Mindmap", self.kind == "mindmap").icon(IconName::Network).on_click(cx.listener(|m, _, _, cx| m.set_kind("mindmap", cx))))
            .child(chip("mk-unlinked", "Unlinked", self.kind == "unlinked").on_click(cx.listener(|m, _, _, cx| m.set_kind("unlinked", cx))))
            .child(div().flex_1())
            .when(has_project, |d| d.child(chip("ms-project", "This project", self.scope == "project").on_click(cx.listener(|m, _, _, cx| m.set_scope("project", cx)))))
            .child(chip("ms-all", "All projects", self.scope == "all").on_click(cx.listener(|m, _, _, cx| m.set_scope("all", cx))))
    }
}
