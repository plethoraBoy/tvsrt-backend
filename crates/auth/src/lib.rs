use jsonwebtoken::{decode, DecodingKey, TokenData, Validation};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub email: String,
    pub role_id: String,
    pub role: String,
    pub typ: String,
    pub jti: String,
    pub exp: usize,
}

pub fn verify_access(
    token: &str,
    secret: &str,
) -> Result<TokenData<Claims>, jsonwebtoken::errors::Error> {
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )?;
    if data.claims.typ != "access" {
        return Err(jsonwebtoken::errors::Error::from(
            jsonwebtoken::errors::ErrorKind::InvalidToken,
        ));
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{encode, EncodingKey, Header};

    #[test]
    fn verifies_access_tokens_and_rejects_refresh() {
        let secret = "test-secret";
        let claims = Claims {
            sub: "u".into(),
            email: "e".into(),
            role_id: "r".into(),
            role: "Admin".into(),
            typ: "access".into(),
            jti: "j".into(),
            exp: 9_999_999_999,
        };
        let token = encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap();
        assert!(verify_access(&token, secret).is_ok());

        let refresh = Claims {
            typ: "refresh".into(),
            ..claims
        };
        let token = encode(
            &Header::default(),
            &refresh,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap();
        assert!(verify_access(&token, secret).is_err());
    }
}
