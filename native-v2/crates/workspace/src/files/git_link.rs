//! From a file to Git: File history, Blame, and Open in Git for one that is changed. Which repository a file stands in
//! is asked once for a project; whether it is changed, when it is opened or saved.

use super::{store::*, *};
use crundi_core::files as rules;
use std::collections::HashMap;

#[derive(Clone, Debug, PartialEq)]
pub struct Repo { pub repo: String, pub dir: String }

/// Each project's repositories, once they are known.
#[derive(Default)]
struct Repos(HashMap<String, Vec<Repo>>);
impl Global for Repos {}

/// What was asked of a project's files while its repositories were still being read: asked once they come.
#[derive(Default)]
struct Waiting(HashMap<String, Vec<Box<dyn FnOnce(&mut App)>>>);
impl Global for Waiting {}

fn able(cx: &App) -> bool { !crundi_shell::stores(cx).projects.read(cx).collaborator() && crundi_shell::caps::has(cx, "git-graph") == Some(true) }

/// The repository a file stands in: the innermost of them.
fn in_repo<'a>(repos: &'a [Repo], file: &str) -> Option<&'a Repo> {
    repos.iter().filter(|r| rules::under(&r.dir, file) && !rules::same(&r.dir, file)).max_by_key(|r| rules::norm(&r.dir).len())
}

/// Ask for a project's repositories, once (`again`: Refresh by hand).
pub fn load(project: &str, again: bool, cx: &mut App) {
    if project.is_empty() || !able(cx) || (!again && cx.default_global::<Repos>().0.contains_key(project)) { return; }
    let Some(api) = crundi_shell::api(cx) else { return };
    let project = project.to_string();
    cx.default_global::<Repos>().0.entry(project.clone()).or_default();
    cx.default_global::<Waiting>().0.entry(project.clone()).or_default();
    let url = format!("/api/git/repos?project={}", crate::enc(&project));
    crundi_shell::run(cx, move || answered(api.get(&url)), move |r, cx| {
        if let Ok(v) = r {
            let l = v.get("repos").and_then(|r| r.as_array()).map(|l| l.iter().map(|r| Repo { repo: s(r, "repo"), dir: s(r, "dir") }).collect()).unwrap_or_default();
            cx.default_global::<Repos>().0.insert(project.clone(), l);
        }
        let waited = cx.default_global::<Waiting>().0.remove(&project).unwrap_or_default();
        for f in waited { f(cx); }
    });
}

/// Whether Git can show this file: the open project's, in one of its repositories, for one who has a history here.
pub fn can(project: &str, file: &str, cx: &App) -> bool {
    able(cx) && project == crundi_shell::project(cx) && cx.try_global::<Repos>().and_then(|r| r.0.get(project)).is_some_and(|l| in_repo(l, file).is_some())
}

/// Whether Git has it as changed: `then` hears it, unless there is nothing to ask.
pub fn changed(project: &str, file: &str, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    // (Opened before its project's repositories are known: asked when they come, not dropped.)
    if !cx.default_global::<Repos>().0.contains_key(project) { load(project, false, cx); }
    if let Some(w) = cx.default_global::<Waiting>().0.get_mut(project) {
        let (p, f) = (project.to_string(), file.to_string());
        w.push(Box::new(move |cx| changed(&p, &f, cx, then)));
        return;
    }
    let Some(r) = cx.try_global::<Repos>().and_then(|r| r.0.get(project)).and_then(|l| in_repo(l, file)).cloned() else { return };
    let (Some(api), true) = (crundi_shell::api(cx), able(cx)) else { return };
    let name = rules::rel(&r.dir, file);
    let url = format!("/api/git/info?project={}&repo={}", crate::enc(project), crate::enc(&r.repo));
    crundi_shell::run(cx, move || answered(api.get(&url)), move |a, cx| if let Ok(v) = a { then(v.get("files").and_then(|f| f.as_array()).is_some_and(|l| l.iter().any(|f| s(f, "file") == name)), cx) });
}

/// What of a file Git shows.
pub use crate::git::FileView as GitView;

/// The one door to Git's screens for a file (`repo`: which of the project's, "" for its own; `file`: its path in that
/// repository).
pub fn open_in_git(project: &str, repo: &str, file: &str, view: GitView, cx: &mut App) {
    crate::git::show(project, crate::git::Want { repo: repo.into(), file: file.into(), view }, cx);
}

pub fn go(project: &str, file: &str, view: GitView, cx: &mut App) {
    let r = cx.try_global::<Repos>().and_then(|r| r.0.get(project)).and_then(|l| in_repo(l, file)).cloned();
    let (repo, name) = match r { Some(r) => (r.repo.clone(), rules::rel(&r.dir, file)), None => (String::new(), rules::rel(&wins::root_of(project, cx), file)) };
    open_in_git(project, &repo, &name, view, cx);
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_file_is_the_innermost_repositorys() {
        let l = [("", "/p"), ("lib", "/p/lib")].map(|(r, d)| Repo { repo: r.into(), dir: d.into() });
        assert_eq!([in_repo(&l, "/p/a.js"), in_repo(&l, "/p/lib/x.js"), in_repo(&l, "/q/a"), in_repo(&l, "/p")].map(|r| r.map(|r| r.repo.as_str())), [Some(""), Some("lib"), None, None]);
    }
}
