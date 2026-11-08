//! Accounts: what people and AI agents share. Every account has one row in
//! `accounts` and one row with the same id in `users` (a person) or `agents`
//! (an AI agent).

use sqlx::SqlitePool;

use crate::http::HttpError;

/// Which table holds the rest of an account.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
  /// A person, in `users`.
  User,
  /// An AI agent, in `agents`.
  Agent,
}

impl Kind {
  pub fn as_str(self) -> &'static str {
    match self {
      Self::User => "user",
      Self::Agent => "agent",
    }
  }

  pub fn parse(value: &str) -> Option<Self> {
    match value {
      "user" => Some(Self::User),
      "agent" => Some(Self::Agent),
      _ => None,
    }
  }

  pub fn is_agent(self) -> bool {
    self == Self::Agent
  }

  /// The answer for an id that isn't an account of this kind.
  pub fn not_found(self) -> HttpError {
    match self {
      Self::User => HttpError::not_found("USER_NOT_FOUND", "The user was not found."),
      Self::Agent => HttpError::not_found("AGENT_NOT_FOUND", "The AI agent was not found."),
    }
  }
}

/// The kind of account `id` is, or `None` when there is no such account.
pub async fn kind(
  pool: &SqlitePool,
  id: &str,
) -> Result<Option<Kind>, sqlx::Error> {
  let kind: Option<String> = sqlx::query_scalar("SELECT kind FROM accounts WHERE id = $1")
    .bind(id)
    .fetch_optional(pool)
    .await?;
  Ok(kind.as_deref().and_then(Kind::parse))
}

/// Refuses an id that names an account of the other kind, so
/// `/users/{id}/…` never serves an AI agent and `/agents/{id}/…` never
/// serves a person. `me` and ids that name no account pass, and the
/// service answers for them as it always has.
pub async fn require_kind(
  pool: &SqlitePool,
  id: &str,
  expected: Kind,
) -> Result<(), HttpError> {
  if id == "me" {
    return Ok(());
  }
  match kind(pool, id).await? {
    Some(found) if found != expected => Err(expected.not_found()),
    _ => Ok(()),
  }
}
