//! A pane head's tag looks (the web's .term-kind-tag "chat", .term-plan-tag,
//! .term-collab-tag, .term-factory-tag), which the workbench head names.

/// kind ("chat": accent text, the border colour), the plan pill's states
/// (planning sky, proposed yellow, executing green, rejected muted),
/// a collaborator's name (sky) and a factory's Manager (accent).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum HeadTagLook { Kind, Planning, Proposed, Executing, Rejected, Collab, Factory }
