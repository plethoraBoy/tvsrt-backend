use sqlx::PgPool;
use uuid::Uuid;

pub async fn claim(pool: &PgPool, scope: &str, key: &str, payload_hash: &str) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        "INSERT INTO \"IdempotencyKey\" (scope, key, \"requestHash\", status, \"expiresAt\") VALUES ($1,$2,$3,'PENDING', NOW() + INTERVAL '24 hours') ON CONFLICT DO NOTHING"
    )
    .bind(scope).bind(key).bind(payload_hash)
    .execute(pool).await?;
    Ok(result.rows_affected() == 1)
}

pub async fn complete(pool: &PgPool, scope: &str, key: &str, response: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE \"IdempotencyKey\" SET status = 'COMPLETED', response = $1 WHERE scope = $2 AND key = $3")
        .bind(response).bind(scope).bind(key).execute(pool).await?;
    Ok(())
}

pub async fn fail(pool: &PgPool, scope: &str, key: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE \"IdempotencyKey\" SET status = 'FAILED' WHERE scope = $1 AND key = $2")
        .bind(scope).bind(key).execute(pool).await?;
    Ok(())
}

pub fn new_key() -> String {
    Uuid::new_v4().to_string()
}