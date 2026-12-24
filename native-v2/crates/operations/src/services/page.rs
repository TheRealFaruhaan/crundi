//! A service's own part of the screen: its log.

use super::*;

/// svcLogs: the inline logs, a toggle.
pub(super) fn logs(key: &str, cx: &mut App) {
    if upd(cx, |st, _| st.logs.remove(key).is_some()) { return; }
    let k = key.to_string();
    let path = format!("/api/services/{}/logs", kit::enc(&k));
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        let text = match r {
            Ok(v) => {
                let t = kit::strs(&v, "logs").join("\n");
                if t.is_empty() { "(no logs)".into() } else { t }
            }
            Err(e) => format!("Error: {e}"),
        };
        upd(cx, |st, _| {
            st.logs.insert(k.clone(), text);
            let h = st.log_scroll.entry(k).or_default().clone();
            h.scroll_to_bottom();
        });
    });
}
