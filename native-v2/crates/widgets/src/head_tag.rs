//! A pane head's tags and its state badge (the web's .term-kind-tag "chat",
//! .term-plan-tag, .term-collab-tag, .term-factory-tag and
//! .term-agent-badge), and a head button sized to its label (the secrets
//! line of a narrow head's "…" menu). Added by Workbench (AREAS.md, "A new
//! control").

use crate::{head_button, HeadContent, HeadLook};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// kind ("chat": accent text, the border colour), the plan pill's states
/// (planning sky, proposed yellow, executing green, rejected muted),
/// a collaborator's name (sky) and a factory's Manager (accent).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum HeadTagLook { Kind, Planning, Proposed, Executing, Rejected, Collab, Factory }
