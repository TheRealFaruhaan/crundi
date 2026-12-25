//! What a person reads when the server cannot be reached (round 4, item 2).
//! The network library's own text ("io: Connection refused (os error 111)")
//! is for the log, never the screen: every `ApiError::Net` reads as
//! [`CANNOT_REACH`], and its raw text is logged once when it is made.

use crate::api::ApiError;
use std::fmt::Display;
use std::sync::Mutex;

/// The words for a server that cannot be reached, on every screen (the
/// web's ErrorWords and Android's ErrorText.OFFLINE, design-system.md).
pub const CANNOT_REACH: &str = "The server cannot be reached. Check the connection and try again.";

/// The same after a colon ("Could not load the notes: the server cannot be
/// reached"), as the web's notLoaded and field errors say it.
pub const REASON: &str = "the server cannot be reached";

/// The pages before the app say it as what happened, then what to do
/// (`crundi-signin.js`, design-system.md "Around the tabs").
pub const SIGN_IN: &str = "Could not reach the server. Check the connection and try again.";

/// What a person reads for a failed call: the server's own words when it
/// answered, [`CANNOT_REACH`] when it could not be reached.
pub fn says(e: &ApiError) -> String {
    match e {
        ApiError::Net(_) => CANNOT_REACH.to_string(),
        e => e.to_string(),
    }
}

/// The reason after a colon: [`REASON`] when not reached, else the
/// server's words without a closing full stop.
pub fn reason(e: &ApiError) -> String {
    match e {
        ApiError::Net(_) => REASON.to_string(),
        e => e.to_string().trim_end_matches('.').to_string(),
    }
}

/// [`reason`] for an error already in words (`crundi_shell::call` gives
/// its failure as text): [`REASON`] for [`CANNOT_REACH`].
pub fn reason_of(text: &str) -> String {
    if text == CANNOT_REACH { REASON.to_string() } else { text.trim_end_matches('.').to_string() }
}

/// A call that could not reach the server: its raw text goes to the log
/// (once while it stays the same, so a poll does not fill the log), and
/// the error carries it for anything that needs the detail.
pub fn net(raw: impl Display) -> ApiError {
    let raw = raw.to_string();
    static LAST: Mutex<String> = Mutex::new(String::new());
    let mut last = LAST.lock().unwrap_or_else(|p| p.into_inner());
    if *last != raw {
        log::warn!("cannot reach the server: {raw}");
        last.clone_from(&raw);
    }
    ApiError::Net(raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_raw_text_never_reaches_the_screen() {
        let e = net("io: Connection refused (os error 111)");
        assert_eq!(says(&e), "The server cannot be reached. Check the connection and try again.");
        assert_eq!(e.to_string(), says(&e), "Display is what a person reads");
        assert_eq!(reason(&e), "the server cannot be reached");
        assert_eq!(reason_of(&e.to_string()), "the server cannot be reached");
        assert_eq!(reason_of("Unknown project."), "Unknown project");
        assert!(matches!(&e, ApiError::Net(m) if m.contains("os error 111")), "the detail stays on the error for the log");
        assert_eq!(says(&ApiError::Status(500, "Disk full".into())), "Disk full");
        assert_eq!(says(&ApiError::Status(502, String::new())), "The server answered 502");
    }
}
