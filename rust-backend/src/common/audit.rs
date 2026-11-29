use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

/// Server-side only: clients may read audit logs but never insert or edit them.
/// A stale JWT user id must not turn a successful business operation into a 500.
pub async fn record(
    pool: &PgPool,
    user_id: Option<&str>,
    action: &str,
    entity: &str,
    entity_id: Option<&str>,
    details: Option<Value>,
) -> sqlx::Result<()> {
    let actor = match user_id {
        Some(id) => {
            let exists: bool =
                sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "User" WHERE id = $1)"#)
                    .bind(id)
                    .fetch_one(pool)
                    .await?;
            if exists {
                Some(id)
            } else {
                None
            }
        }
        None => None,
    };
    sqlx::query(
        r#"INSERT INTO "AuditLog" (id, "userId", action, entity, "entityId", details, "createdAt")
           VALUES ($1, $2, $3, $4, $5, $6, NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(actor)
    .bind(action)
    .bind(entity)
    .bind(entity_id)
    .bind(details.map(|value| value.to_string()))
    .execute(pool)
    .await?;
    Ok(())
}
