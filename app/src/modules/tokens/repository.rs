use super::model::TokenMetadata;
use sqlx::SqlitePool;
/// The environment's tokens, leaving out those revoked or expired before
/// `cutoff`. A token whose expiry is empty never expires; it is its own
/// half of the query so each half seeks runner_tokens_expiry_idx.
pub async fn list(
  pool: &SqlitePool,
  id: &str,
  cutoff: &str,
) -> Result<Vec<TokenMetadata>, sqlx::Error> {
  sqlx::query_as(
    "SELECT id,environment_id,name,created_at,expires_at,last_used_at,revoked_at FROM runner_tokens WHERE environment_id=$1 AND expires_at > $2 AND (revoked_at IS NULL OR revoked_at > $2) \
     UNION ALL \
     SELECT id,environment_id,name,created_at,expires_at,last_used_at,revoked_at FROM runner_tokens WHERE environment_id=$1 AND expires_at IS NULL AND (revoked_at IS NULL OR revoked_at > $2) \
     ORDER BY name",
  )
    .bind(id)
    .bind(cutoff)
    .fetch_all(pool)
    .await
}
pub async fn find(
  pool: &SqlitePool,
  id: &str,
) -> Result<Option<TokenMetadata>, sqlx::Error> {
  sqlx::query_as("SELECT id,environment_id,name,created_at,expires_at,last_used_at,revoked_at FROM runner_tokens WHERE id=$1").bind(id).fetch_optional(pool).await
}
