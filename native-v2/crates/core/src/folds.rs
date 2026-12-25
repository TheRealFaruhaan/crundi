//! Ports the composer bar's and the panel header's folds by width: the container queries `cc-bar` (ds.css 1158,
//! chat-composer.css 86 to 98) and `ds-ph` (ds.css 604, src/webapp-html.js 272 to 307), as docs/design-system.md
//! › Panels gives them (Android: ComposerFolds, DsPanelFold). Every number is the composer's or the panel's own
//! width, never the window's; `phone` is the window under 640 (the web's media query).

/// The composer bar's folds, so that Voice, Stop and Send never move.
pub const SEND_KEYS_FROM: f32 = 588.0;
pub const CONTEXT_FROM: f32 = 502.0;
pub const MODEL_NAME_FROM: f32 = 367.0;
pub const MODE_WORD_FROM: f32 = 345.0;
pub const MODEL_CHEVRON_FROM: f32 = 318.0;

/// What the composer bar shows at its width.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ComposerFold {
    /// The send-key hint (Enter sends).
    pub send_keys: bool,
    /// The context meter; when it has folded the panel's "…" gains the Context row.
    pub context: bool,
    /// The permission pill takes its short label.
    pub short_mode: bool,
    /// The model pill reads its family alone ("Opus").
    pub model_family: bool,
    /// The permission pill is its icon alone.
    pub mode_icon_only: bool,
    /// The model pill keeps its chevron.
    pub model_chevron: bool,
}

/// The composer's folds at its own width `w`. On the phone the meter and the hint live in the panel's sheet and
/// the pill has its short label, whatever the width.
pub fn composer(w: f32, phone: bool) -> ComposerFold {
    ComposerFold {
        send_keys: !phone && w >= SEND_KEYS_FROM,
        context: !phone && w >= CONTEXT_FROM,
        short_mode: phone || w < CONTEXT_FROM,
        model_family: w < MODEL_NAME_FROM,
        mode_icon_only: w < MODE_WORD_FROM,
        model_chevron: w >= MODEL_CHEVRON_FROM,
    }
}

/// The panel header's folds, by the panel's width.
pub const KIND_FROM: f32 = 520.0;
pub const TOOLS_FROM: f32 = 360.0;
pub const LONG_TITLE_FROM: f32 = 560.0;
/// The chat's own, in this order (Q13).
pub const CHAT_MENU_FROM: f32 = 591.0;
pub const CHAT_KIND_FROM: f32 = 531.0;
pub const CHAT_WORD_FROM: f32 = 496.0;
pub const CHAT_SECRETS_FROM: f32 = 439.0;
pub const CHAT_TITLE_FROM: f32 = 396.0;

/// What a panel's header shows. Close and "…" never fold; what folds becomes rows of "…".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HeaderFold {
    /// The kind after the title (its parts then go to the "…" as rows: the PC, whose chat, the factory).
    pub kind: bool,
    /// The state's word ("Working"); its dot and timer stay.
    pub word: bool,
    /// Pin and Full screen as buttons.
    pub pin_full: bool,
    /// The per-panel buttons.
    pub tools: bool,
    /// The chat's Text size as a button.
    pub text_size: bool,
    /// The chat's Secrets as a button.
    pub secrets: bool,
    /// The long title (50 characters) in place of the short one (20).
    pub long_title: bool,
    /// The chat's title may shrink to its ellipsis (the last fold).
    pub title_ellipsis: bool,
}

/// The header's folds for a panel `w` wide; `chat` takes the chat panel's numbers. On the phone the header is the
/// title, the state, "…" and Close.
pub fn header(w: f32, chat: bool, phone: bool) -> HeaderFold {
    if phone {
        return HeaderFold { kind: false, word: true, pin_full: false, tools: false, text_size: false, secrets: false, long_title: false, title_ellipsis: true };
    }
    let wide = w >= TOOLS_FROM;
    if chat {
        HeaderFold {
            kind: w >= CHAT_KIND_FROM,
            word: w >= CHAT_WORD_FROM,
            pin_full: wide && w >= CHAT_MENU_FROM,
            tools: wide,
            text_size: wide && w >= CHAT_MENU_FROM,
            secrets: wide && w >= CHAT_SECRETS_FROM,
            long_title: w >= LONG_TITLE_FROM,
            title_ellipsis: w < CHAT_TITLE_FROM,
        }
    } else {
        HeaderFold { kind: w >= KIND_FROM, word: true, pin_full: wide, tools: wide, text_size: wide, secrets: wide, long_title: w >= LONG_TITLE_FROM, title_ellipsis: true }
    }
}

/// A header tool that can fold, in the header's fixed order (Q11).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tool {
    /// A per-panel button (a chat's Agents and Background commands, a kind's own tools).
    Own,
    Secrets,
    TextSize,
    Pin,
    Full,
}

impl HeaderFold {
    /// Whether `t` is drawn as a button.
    pub fn shows(&self, t: Tool) -> bool {
        match t {
            Tool::Own => self.tools,
            Tool::Secrets => self.secrets,
            Tool::TextSize => self.text_size,
            Tool::Pin | Tool::Full => self.pin_full,
        }
    }
    /// The header's tools that have folded, in its order: the first rows of its "…".
    pub fn folded(&self, tools: &[Tool]) -> Vec<Tool> {
        tools.iter().copied().filter(|t| !self.shows(*t)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_composer_folds_in_order() {
        let at = |w| composer(w, false);
        assert_eq!(at(600.0), ComposerFold { send_keys: true, context: true, short_mode: false, model_family: false, mode_icon_only: false, model_chevron: true });
        assert!(!at(587.9).send_keys && at(587.9).context);
        assert!(at(502.0).context && !at(501.0).context && at(501.0).short_mode);
        assert!(!at(367.0).model_family && at(366.0).model_family);
        assert!(!at(345.0).mode_icon_only && at(344.0).mode_icon_only);
        assert!(at(318.0).model_chevron && !at(317.0).model_chevron);
        let p = composer(620.0, true);
        assert!(!p.send_keys && !p.context && p.short_mode && !p.model_family);
    }

    #[test]
    fn the_header_folds_in_order() {
        let any = |w| header(w, false, false);
        assert!(any(520.0).kind && !any(519.0).kind && any(519.0).tools);
        assert!(any(360.0).tools && !any(359.0).tools && !any(359.0).pin_full);
        assert!(any(560.0).long_title && !any(559.0).long_title);
        let chat = |w| header(w, true, false);
        assert!(chat(591.0).text_size && chat(591.0).pin_full && !chat(590.0).text_size && !chat(590.0).pin_full && chat(590.0).kind);
        assert!(chat(531.0).kind && !chat(530.0).kind && chat(530.0).word);
        assert!(chat(496.0).word && !chat(495.0).word && chat(495.0).secrets);
        assert!(chat(439.0).secrets && !chat(438.0).secrets && !chat(438.0).title_ellipsis);
        assert!(!chat(396.0).title_ellipsis && chat(395.0).title_ellipsis);
        assert!(chat(359.0).word == false && !chat(359.0).tools);
        let order = [Tool::Own, Tool::Secrets, Tool::TextSize, Tool::Pin, Tool::Full];
        assert_eq!(chat(500.0).folded(&order), [Tool::TextSize, Tool::Pin, Tool::Full]);
        assert_eq!(chat(420.0).folded(&order), [Tool::Secrets, Tool::TextSize, Tool::Pin, Tool::Full]);
        assert_eq!(any(700.0).folded(&order), []);
        let phone = header(800.0, true, true);
        assert!(!phone.kind && !phone.tools && phone.word && phone.folded(&order).len() == 5);
    }
}
