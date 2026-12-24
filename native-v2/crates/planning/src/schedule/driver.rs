//! What the tests press and read: the "planning:schedule-*" actions and
//! `planningArea.schedule`.

use super::{draft::{ss, Board, Field}, list, page::Page, rules::Choice, store::{self, get, upd}};
use crundi_shell::Stores;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// What is pressed on a page.
const ON_PAGE: [&str; 13] = ["seg", "day", "pick", "cond-pick", "cond-value", "add-cond", "remove-cond", "type", "on", "save", "close", "provision", "rotate"];

/// The driver's "planning:schedule-*" actions.
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let name = name.strip_prefix("schedule-")?;
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    store::ensure(cx);
    match name {
        // The question's answer.
        "ask-answer" => return Some(json!({ "ok": w::ask_answer(a(0) == "true", None, window, cx) })),
        "reload" => super::reload(cx),
        // The list, so many pixels down.
        "scroll" => { upd(cx, |s, cx| { s.list.scroll_by(px(a(0).parse().unwrap_or(0.))); cx.notify(); }); }
        "act" => match a(0).as_str() {
            "add" => store::open(None, window, cx),
            "edit" => store::open(Some(&a(1)), window, cx),
            "enable" => { upd(cx, |s, cx| s.turn(&a(1), cx)); }
            "filter" => { upd(cx, |s, cx| { let all = !s.all; s.set_all(all, cx) }); }
            what => {
                let Some(x) = upd(cx, |s, _| s.row(&a(1)).cloned()).flatten() else { return Some(json!({ "ok": false })) };
                match what { "delete" => store::ask_delete(&a(1), &ss(&x, "name"), window, cx), "copy" => store::copy_address(&x, cx), _ => return None }
            }
        },
        name if ON_PAGE.contains(&name) => {
            let Some(page) = upd(cx, |s, _| s.page.clone()).flatten() else { return Some(json!({ "ok": false })) };
            page.update(cx, |p, cx| press(p, name, &a, window, cx));
        }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

fn press(p: &mut Page, name: &str, a: &dyn Fn(usize) -> String, window: &mut Window, cx: &mut Context<Page>) {
    let n = |i: usize| a(i).parse::<usize>().unwrap_or(0);
    // A select's row, by its place.
    let nth = |c: Choice, i: usize| c.ids.get(i).cloned();
    match name {
        "seg" => p.seg(&a(0), &a(1), window, cx),
        "day" => p.day(n(0) as i64, cx),
        "pick" => {
            let c = match a(0).as_str() { "project" => p.d.projects(&p.lists), "service" => p.d.services(&p.lists), "model" => p.d.models(), "effort" => p.d.efforts(), _ => return };
            if let Some(v) = nth(c, n(1)) { p.pick(&a(0), &v, window, cx); }
        }
        "cond-pick" => {
            let Some(c) = p.d.conds().get(n(0)).cloned() else { return };
            let of = p.d.card(&c, &p.board);
            let v = match a(1).as_str() { "op" => super::rules::OPS.get(n(2)).map(|x| x.0.to_string()), "task" => nth(of.card, n(2)), "todo" => of.todo.and_then(|c| nth(c, n(2))), "status" => nth(of.status, n(2)), _ => None };
            if let Some(v) = v { p.cond_pick(n(0), &a(1), &v, cx); }
        }
        "cond-value" => if let Some(e) = p.conds.get(n(0)).and_then(|c| c.number.clone()) { e.update(cx, |s, cx| s.set_value(a(1), window, cx)); p.numbered(n(0), &a(1), cx); },
        "add-cond" => p.add_cond(&a(0), window, cx),
        "remove-cond" => p.remove_cond(n(0), window, cx),
        "on" => p.set_on(a(0) == "true", cx),
        "save" => p.save(window, cx),
        "close" => p.leave(window, cx),
        "provision" => p.set_fresh(a(0) != "false", cx),
        "rotate" => p.rotate(window, cx),
        "type" => {
            let (field, v) = (a(0), a(1));
            let t = &p.t;
            let e = match field.as_str() {
                "name" => &t.name, "command" => &t.command, "cwd" => &t.cwd, "session-id" => &t.session, "sig-header" => &t.sig, "ts-header" => &t.ts, "idem" => &t.idem,
                "prompt" => { t.prompt.clone().update(cx, |s, cx| s.set_value(v.clone(), window, cx)); return p.typed("prompt", &v, cx); }
                "date" => return p.set_when("date", &v, cx),
                // As it is typed in the picker: "7:5" is 07:05.
                "time" => return p.set_when("time", &crundi_core::when::typed(&v), cx),
                _ => return,
            }.clone();
            e.update(cx, |s, cx| s.set_value(v.clone(), window, cx));
            let field = ["name", "command", "cwd", "session-id", "sig-header", "ts-header", "idem"].into_iter().find(|f| *f == field).unwrap_or("");
            p.typed(field, &v, cx);
        }
        _ => {}
    }
}

/// A select: its rows, and which one is chosen (by its words).
fn choice(c: Choice) -> Value { json!({ "options": c.words, "ids": c.ids, "on": c.words.get(c.on) }) }

fn page(p: &Page, cx: &App) -> Value {
    let v = |e: &Entity<w::InputState>| e.read(cx).value().to_string();
    let (d, new) = (&p.d, p.d.id().is_empty());
    let conds: Vec<Value> = d.conds().iter().enumerate().map(|(i, c)| {
        let of = d.card(c, &p.board);
        json!({ "kind": c["type"], "title": super::rules::cond_name(c), "op": c["op"], "value": p.conds.get(i).and_then(|c| c.number.as_ref()).map(&v),
            "card": choice(of.card), "todo": of.todo.map(choice), "status": choice(of.status) })
    }).collect();
    json!({
        "title": if new && d.name().is_empty() { "New schedule".into() } else { store::titled(&d.name()).to_string() }, "new": new, "id": d.id(),
        "name": v(&p.t.name), "prompt": p.t.prompt.read(cx).value().to_string(), "cwd": v(&p.t.cwd), "command": v(&p.t.command), "sessionId": v(&p.t.session),
        "sigHeader": v(&p.t.sig), "tsHeader": v(&p.t.ts), "idem": v(&p.t.idem), "hookUrl": v(&p.t.address), "hookSecret": v(&p.t.secret),
        "project": choice(d.projects(&p.lists)), "service": choice(d.services(&p.lists)), "model": choice(d.models()), "effort": choice(d.efforts()), "conds": conds,
        "board": match &p.board { Board::Loading => "loading", Board::Failed(_) => "failed", Board::Here(_) => "here" },
        "errors": p.errs.iter().map(|(f, why): &(Field, _)| (f.key(), json!(why))).collect::<serde_json::Map<_, _>>(),
        "saving": p.saving, "refused": p.refused.as_ref().map(|r| r.to_string()), "notice": p.said.as_ref().map(|s| s.1.to_string()), "lost": p.lost,
        "dirty": d.dirty(), "fresh": d.fresh, "scroll": f32::from(p.scroll.offset().y), "draft": d.v,
    })
}

pub fn state(_: &Stores, _: &mut Window, cx: &mut App) -> Value {
    let Some(h) = get(cx) else { return Value::Null };
    let ask = w::ask_props(cx);
    let s = h.read(cx);
    let (now, services) = (list::now(), json!(s.services.as_ref().map(|r| r.to_vec()).unwrap_or_default()));
    let items: Vec<Value> = s.rows.iter().flat_map(|r| r.iter()).map(|x| json!({
        "id": ss(x, "id"), "name": ss(x, "name"), "project": ss(x, "project"), "enabled": s.is_on(x),
        "when": list::when_line(x, now), "does": list::does_line(x, &services), "last": list::ran(&x["lastRun"], now).plain().to_string(),
    })).collect();
    json!({
        "state": match (&s.rows, &s.err) { (Some(_), _) => "ok", (_, Some(_)) => "error", _ => "loading" },
        "error": s.err.as_ref().map(|e| format!("{e:?}")).unwrap_or_default(), "hasProject": !s.project.is_empty(), "filter": !s.all,
        "empty": if s.shows_all() { "No scheduled tasks" } else { "No scheduled tasks for this project" },
        "items": items, "turning": s.is_turning(), "scroll": -f32::from(s.list.scroll_px_offset_for_scrollbar().y),
        "dialog": s.page.as_ref().map(|p| page(p.read(cx), cx)),
        // A page takes no pointer from what is around it.
        "pointerModal": false,
        // The question that is open, until the driver reports the ask layer.
        "ask": ask,
    })
}
