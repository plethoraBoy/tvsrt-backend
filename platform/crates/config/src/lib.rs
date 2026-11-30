use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    pub port: u16,
    pub jwt_secret: String,
    pub request_timeout_ms: u64,
    pub rate_limit_max: usize,
    pub legacy_backend_url: Option<String>,
    pub service_urls: std::collections::HashMap<String, String>,
    /// v1 routes owned by services that have actually been extracted. Every
    /// other v1 route is rewritten to /api/* and forwarded to the monolith.
    pub extracted_services: std::collections::HashSet<String>,
}

impl Config {
    pub fn from_env() -> Self {
        let mut service_urls = std::collections::HashMap::new();
        for service in [
            "identity",
            "orders",
            "catalog",
            "kitchen",
            "payments",
            "billing",
            "inventory",
            "restaurant",
            "customers",
            "reporting",
            "notifications",
            "platform",
        ] {
            let key = format!("SERVICE_{}_URL", service.to_uppercase());
            let default = format!(
                "http://127.0.0.1:{}",
                8001 + SERVICE_ORDER
                    .iter()
                    .position(|s| *s == service)
                    .unwrap_or(0)
            );
            service_urls.insert(service.to_string(), env::var(&key).unwrap_or(default));
        }
        Self {
            extracted_services: env::var("EXTRACTED_SERVICES")
                .unwrap_or_else(|_| {
                    "catalog,identity,orders,kitchen,payments,billing,inventory,restaurant,customers,reporting,notifications,platform"
                        .to_string()
                })
                .split(',')
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .collect(),
            port: env::var("API_GATEWAY_PORT")
                .or_else(|_| env::var("PORT"))
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(8000),
            jwt_secret: env::var("JWT_SECRET").unwrap_or_else(|_| "dev-secret".to_string()),
            request_timeout_ms: env::var("UPSTREAM_TIMEOUT_MS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(5000),
            rate_limit_max: env::var("RATE_LIMIT_MAX")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(1000),
            legacy_backend_url: env::var("LEGACY_BACKEND_URL").ok(),
            service_urls,
        }
    }

    pub fn service_url(&self, service: &str) -> Option<&str> {
        self.service_urls.get(service).map(String::as_str)
    }
}

const SERVICE_ORDER: &[&str] = &[
    "identity",
    "orders",
    "catalog",
    "kitchen",
    "payments",
    "billing",
    "inventory",
    "restaurant",
    "customers",
    "reporting",
    "notifications",
    "platform",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_service_urls() {
        let config = Config::from_env();
        assert!(config
            .service_url("identity")
            .unwrap()
            .starts_with("http://"));
        assert!(config.service_url("catalog").unwrap().contains("8003"));
    }
}
