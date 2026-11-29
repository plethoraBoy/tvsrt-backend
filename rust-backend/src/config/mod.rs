use std::env;

pub struct Config {
    pub database_url: String,
    pub jwt_secret: String,
    pub jwt_refresh_secret: String,
    pub port: u16,
}

impl Config {
    pub fn from_env() -> Self {
        let mut database_url = env::var("DATABASE_URL")
            .or_else(|_| env::var("POSTGRES_URL"))
            .or_else(|_| env::var("SUPABASE_URL"))
            .ok()
            .filter(|v| !v.trim().is_empty())
            .expect("DATABASE_URL (or POSTGRES_URL/SUPABASE_URL) must be set to a PostgreSQL connection string");

        // Tolerate common copy/paste mistakes in dashboard env editors.
        database_url = database_url
            .trim()
            .trim_matches('"')
            .trim_matches('\'')
            .to_string();
        if let Some(stripped) = database_url.strip_prefix("DATABASE_URL=") {
            database_url = stripped.trim_matches('"').trim_matches('\'').to_string();
        }

        if !database_url.starts_with("postgres://") && !database_url.starts_with("postgresql://") {
            panic!(
                "DATABASE_URL must start with postgres:// or postgresql:// (got {:?})",
                &database_url[..database_url.len().min(40)]
            );
        }

        let jwt_secret = env::var("JWT_SECRET").unwrap_or_else(|_| "dev-secret".to_string());
        let jwt_refresh_secret =
            env::var("JWT_REFRESH_SECRET").unwrap_or_else(|_| jwt_secret.clone());
        if !cfg!(debug_assertions) && (jwt_secret.len() < 32 || jwt_refresh_secret.len() < 32) {
            panic!("JWT_SECRET and JWT_REFRESH_SECRET must each be at least 32 characters in production");
        }
        Self {
            database_url,
            jwt_refresh_secret,
            jwt_secret,
            port: env::var("PORT")
                .unwrap_or_else(|_| "4000".to_string())
                .parse()
                .unwrap_or(4000),
        }
    }
}
