use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use std::time::Duration;

pub async fn create_pool(database_url: &str) -> PgPool {
    PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(5))
        .connect(database_url)
        .await
        .expect("failed to connect to database")
}

/// Dev bootstrap. Only called when AUTO_MIGRATE=true so a production database
/// is never changed by server startup.
pub async fn ensure_schema(pool: &PgPool) {
    for sql in [
        include_str!("../../migrations/001_auth.sql"),
        include_str!("../../migrations/002_core.sql"),
        include_str!("../../migrations/003_web_support.sql"),
        include_str!("../../migrations/004_seed.sql"),
    ] {
        sqlx::raw_sql(sql)
            .execute(pool)
            .await
            .expect("failed to apply migration");
    }
}