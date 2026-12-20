use std::{
    env,
    error::Error,
    net::{IpAddr, SocketAddr},
};

pub struct Config {
    pub database_url: String,
    pub address: SocketAddr,
    pub secure_cookie: bool,
    pub auth_requests_per_minute: usize,
    pub admin: Option<AdminConfig>,
}

pub struct AdminConfig {
    pub email: String,
    pub password: String,
}

fn admin_config(
    email: Option<String>,
    password: Option<String>,
) -> Result<Option<AdminConfig>, Box<dyn Error>> {
    match (email, password) {
        (None, None) => Ok(None),
        (Some(email), Some(password)) => {
            let email = crate::model::normalize_email(&email)?;
            if !(10..=1024).contains(&password.len()) {
                return Err("ADMIN_BOOTSTRAP_PASSWORD must be between 10 and 1024 bytes".into());
            }
            Ok(Some(AdminConfig { email, password }))
        }
        _ => Err("ADMIN_EMAIL and ADMIN_BOOTSTRAP_PASSWORD must be set together".into()),
    }
}

fn optional_env(name: &str) -> Result<Option<String>, Box<dyn Error>> {
    match env::var(name) {
        Ok(value) => Ok(Some(value)),
        Err(env::VarError::NotPresent) => Ok(None),
        Err(env::VarError::NotUnicode(_)) => Err(format!("{name} must be valid Unicode").into()),
    }
}

impl Config {
    pub fn from_env() -> Result<Self, Box<dyn Error>> {
        let port = env::var("PORT")
            .unwrap_or_else(|_| "3000".into())
            .parse::<u16>()?;
        let secure_cookie = match env::var("COOKIE_SECURE").as_deref() {
            Ok("false") => false,
            Ok("true") | Err(_) => true,
            Ok(_) => return Err("COOKIE_SECURE must be true or false".into()),
        };
        let host = optional_env("BIND_ADDRESS")?
            .unwrap_or_else(|| {
                if secure_cookie {
                    "0.0.0.0"
                } else {
                    "127.0.0.1"
                }
                .into()
            })
            .parse::<IpAddr>()?;
        let auth_requests_per_minute = env::var("AUTH_REQUESTS_PER_MINUTE")
            .unwrap_or_else(|_| "10".into())
            .parse::<usize>()?;
        if auth_requests_per_minute == 0 {
            return Err("AUTH_REQUESTS_PER_MINUTE must be greater than zero".into());
        }
        Ok(Self {
            database_url: env::var("DATABASE_URL")?,
            address: (host, port).into(),
            secure_cookie,
            auth_requests_per_minute,
            admin: admin_config(
                optional_env("ADMIN_EMAIL")?,
                optional_env("ADMIN_BOOTSTRAP_PASSWORD")?,
            )?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_admin_configuration() {
        assert!(admin_config(None, None).unwrap().is_none());
        assert!(admin_config(Some("a@example.com".into()), None).is_err());
        assert!(admin_config(None, Some("long password".into())).is_err());
        assert!(admin_config(Some("invalid".into()), Some("long password".into())).is_err());
        assert!(admin_config(Some("a@example.com".into()), Some("short".into())).is_err());
        let admin = admin_config(
            Some(" Admin@Example.com ".into()),
            Some("long password".into()),
        )
        .unwrap()
        .unwrap();
        assert_eq!(admin.email, "admin@example.com");
    }
}
