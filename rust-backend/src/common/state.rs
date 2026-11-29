use sqlx::PgPool;
use std::sync::Arc;
use tokio::sync::broadcast;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub jwt_secret: String,
    pub jwt_refresh_secret: String,
    pub tx: broadcast::Sender<String>,
}

impl AppState {
    pub fn new(pool: PgPool, jwt_secret: String, jwt_refresh_secret: String) -> Self {
        let (tx, _) = broadcast::channel(100);
        Self { pool, jwt_secret, jwt_refresh_secret, tx }
    }
}

pub type SharedState = Arc<AppState>;