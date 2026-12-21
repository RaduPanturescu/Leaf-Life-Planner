mod config;
mod limit;
mod model;
#[cfg(test)]
mod profile_tests;

use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{rejection::JsonRejection, ConnectInfo, DefaultBodyLimit, Path, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, get_service, post, put},
    Json, Router,
};
use config::Config;
use limit::RateLimiter;
use model::{
    AccountStatus, AdminUser, Credentials, Item, ItemInput, Preferences, RegistrationSetting, User,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::{net::SocketAddr, sync::Arc};
use tower_http::{compression::CompressionLayer, services::ServeDir, trace::TraceLayer};
use uuid::Uuid;

struct AppState {
    db: PgPool,
    secure_cookie: bool,
    auth_limiter: RateLimiter,
}

type App = Arc<AppState>;
type Result<T> = std::result::Result<T, AppError>;

#[derive(Debug)]
struct AppError(StatusCode, &'static str);

// Shared by bootstrap and registration, including across server instances.
const BOOTSTRAP_LOCK: i64 = 0x4441594d41524b;

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let mut response = (self.0, Json(json!({ "error": self.1 }))).into_response();
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        response
    }
}

impl From<sqlx::Error> for AppError {
    fn from(error: sqlx::Error) -> Self {
        eprintln!("Database error: {error}");
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            "A database error occurred.",
        )
    }
}

fn cookie(id: &str, secure: bool, max_age: u64) -> String {
    format!(
        "daymark_session={id}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max_age}{}",
        if secure { "; Secure" } else { "" }
    )
}

async fn no_store(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

async fn security_headers(State(secure): State<bool>, request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"),
    );
    if secure {
        headers.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000"),
        );
    }
    response
}

fn session_id(headers: &HeaderMap) -> Option<Uuid> {
    headers
        .get(header::COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|cookies| {
            cookies.split(';').find_map(|cookie| {
                let (name, value) = cookie.trim().split_once('=')?;
                (name == "daymark_session").then_some(value)
            })
        })
        .and_then(|value| Uuid::parse_str(value).ok())
}

async fn authenticated_user(state: &App, headers: &HeaderMap) -> Result<User> {
    let token = session_id(headers).ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    sqlx::query_as::<_, User>(
        "SELECT users.id, users.email, users.is_admin FROM users JOIN sessions ON sessions.user_id = users.id \
         WHERE sessions.id = $1 AND sessions.expires_at > now() AND users.is_active",
    )
    .bind(token)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))
}

fn limit_auth(state: &App, addr: SocketAddr) -> Result<()> {
    if state.auth_limiter.allow(addr.ip()) {
        Ok(())
    } else {
        Err(AppError(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many attempts. Please try again in a minute.",
        ))
    }
}

async fn start_session(state: &App, user: User, expected_hash: Option<&str>) -> Result<Response> {
    let token = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    let (id, email, is_admin, hash): (Uuid, String, bool, String) = sqlx::query_as(
        "SELECT id, email, is_admin, password_hash FROM users WHERE id = $1 AND is_active FOR UPDATE",
    )
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    if expected_hash.is_some_and(|expected| expected != hash) {
        return Err(AppError(
            StatusCode::UNAUTHORIZED,
            "Invalid email or password.",
        ));
    }
    let user = User {
        id,
        email,
        is_admin,
    };
    sqlx::query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '30 days')")
        .bind(token).bind(user.id).execute(&mut *tx).await?;
    tx.commit().await?;
    let mut response = Json(user).into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie(
            &token.to_string(),
            state.secure_cookie,
            30 * 24 * 60 * 60,
        ))
        .expect("valid cookie"),
    );
    Ok(response)
}

async fn register(
    State(state): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(credentials): Json<Credentials>,
) -> Result<Response> {
    limit_auth(&state, addr)?;
    let email = model::normalize_email(&credentials.email)
        .map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    if credentials.password.len() < 10 || credentials.password.len() > 1024 {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "Password must be between 10 and 1024 bytes.",
        ));
    }
    let password = credentials.password;
    let hash = tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(|_| {
        AppError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create account.",
        )
    })?
    .map_err(|_| {
        AppError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create account.",
        )
    })?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(BOOTSTRAP_LOCK)
        .execute(&mut *tx)
        .await?;
    let open: bool =
        sqlx::query_scalar("SELECT registration_open FROM app_settings WHERE id = 1 FOR SHARE")
            .fetch_one(&mut *tx)
            .await?;
    if !open {
        return Err(AppError(StatusCode::FORBIDDEN, "Registration is closed."));
    }
    let result = sqlx::query_as::<_, User>(
        "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) RETURNING id, email, is_admin",
    )
    .bind(Uuid::new_v4())
    .bind(email)
    .bind(&hash)
    .fetch_one(&mut *tx)
    .await;
    let user = match result {
        Ok(user) => user,
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(AppError(
                StatusCode::CONFLICT,
                "An account with that email already exists.",
            ));
        }
        Err(error) => return Err(error.into()),
    };
    tx.commit().await?;
    start_session(&state, user, Some(&hash)).await
}

async fn login(
    State(state): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(credentials): Json<Credentials>,
) -> Result<Response> {
    limit_auth(&state, addr)?;
    let email = model::normalize_email(&credentials.email)
        .map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    if credentials.password.len() > 1024 {
        return Err(AppError(
            StatusCode::UNAUTHORIZED,
            "Invalid email or password.",
        ));
    }
    let row: Option<(Uuid, String, String, bool)> = sqlx::query_as(
        "SELECT id, email, password_hash, is_admin FROM users WHERE email = $1 AND is_active",
    )
    .bind(email)
    .fetch_optional(&state.db)
    .await?;
    let (id, email, hash, is_admin) = row.ok_or(AppError(
        StatusCode::UNAUTHORIZED,
        "Invalid email or password.",
    ))?;
    let password = credentials.password;
    let verified_hash = hash.clone();
    let verified = tokio::task::spawn_blocking(move || {
        PasswordHash::new(&verified_hash)
            .map(|parsed| {
                Argon2::default()
                    .verify_password(password.as_bytes(), &parsed)
                    .is_ok()
            })
            .unwrap_or(false)
    })
    .await
    .map_err(|_| AppError(StatusCode::INTERNAL_SERVER_ERROR, "Could not sign in."))?;
    if !verified {
        return Err(AppError(
            StatusCode::UNAUTHORIZED,
            "Invalid email or password.",
        ));
    }
    start_session(
        &state,
        User {
            id,
            email,
            is_admin,
        },
        Some(&hash),
    )
    .await
}

async fn authenticated_admin(state: &App, headers: &HeaderMap) -> Result<User> {
    let user = authenticated_user(state, headers).await?;
    require_admin(&user)?;
    Ok(user)
}

fn require_admin(user: &User) -> Result<()> {
    if user.is_admin {
        Ok(())
    } else {
        Err(AppError(
            StatusCode::FORBIDDEN,
            "Administrator access required.",
        ))
    }
}

fn require_mutable_account(admin_id: Uuid, target_id: Uuid, target_is_admin: bool) -> Result<()> {
    if admin_id == target_id || target_is_admin {
        Err(AppError(
            StatusCode::FORBIDDEN,
            "Administrator accounts cannot be changed.",
        ))
    } else {
        Ok(())
    }
}

#[derive(Serialize)]
struct AdminOverview {
    registration_open: bool,
    users: Vec<AdminUser>,
}

async fn admin_overview(
    State(state): State<App>,
    headers: HeaderMap,
) -> Result<Json<AdminOverview>> {
    authenticated_admin(&state, &headers).await?;
    let registration_open =
        sqlx::query_scalar("SELECT registration_open FROM app_settings WHERE id = 1")
            .fetch_one(&state.db)
            .await?;
    let users = sqlx::query_as::<_, AdminUser>(
        "SELECT id, email, is_active, is_admin FROM users ORDER BY email",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(AdminOverview {
        registration_open,
        users,
    }))
}

async fn set_registration(
    State(state): State<App>,
    headers: HeaderMap,
    body: std::result::Result<Json<RegistrationSetting>, JsonRejection>,
) -> Result<StatusCode> {
    authenticated_admin(&state, &headers).await?;
    let Json(input) =
        body.map_err(|_| AppError(StatusCode::BAD_REQUEST, "Invalid registration setting."))?;
    sqlx::query("UPDATE app_settings SET registration_open = $1 WHERE id = 1")
        .bind(input.registration_open)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn set_account_status(
    State(state): State<App>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    body: std::result::Result<Json<AccountStatus>, JsonRejection>,
) -> Result<StatusCode> {
    let admin = authenticated_admin(&state, &headers).await?;
    let Json(input) =
        body.map_err(|_| AppError(StatusCode::BAD_REQUEST, "Invalid account status."))?;
    require_mutable_account(admin.id, id, false)?;
    let mut tx = state.db.begin().await?;
    let target: Option<(bool,)> =
        sqlx::query_as("SELECT is_admin FROM users WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    match target {
        None => return Err(AppError(StatusCode::NOT_FOUND, "Account not found.")),
        Some((is_admin,)) => require_mutable_account(admin.id, id, is_admin)?,
    }

    sqlx::query("UPDATE users SET is_active = $1 WHERE id = $2")
        .bind(input.is_active)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if !input.is_active {
        sqlx::query("DELETE FROM sessions WHERE user_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod admin_tests {
    use super::*;

    #[test]
    fn admin_authorization_and_lockout_protection() {
        let admin = User {
            id: Uuid::new_v4(),
            email: "admin@example.com".into(),
            is_admin: true,
        };
        let user = User {
            id: Uuid::new_v4(),
            email: "user@example.com".into(),
            is_admin: false,
        };
        assert!(require_admin(&admin).is_ok());
        assert!(matches!(
            require_admin(&user),
            Err(AppError(StatusCode::FORBIDDEN, _))
        ));
        assert!(require_mutable_account(admin.id, user.id, false).is_ok());
        assert!(require_mutable_account(admin.id, admin.id, true).is_err());
        assert!(require_mutable_account(admin.id, Uuid::new_v4(), true).is_err());
    }
}

async fn me(State(state): State<App>, headers: HeaderMap) -> Result<Json<User>> {
    Ok(Json(authenticated_user(&state, &headers).await?))
}

#[derive(Serialize, sqlx::FromRow)]
struct Profile {
    email: String,
    display_name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProfileInput {
    display_name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PasswordInput {
    current_password: String,
    new_password: String,
}

fn validate_display_name(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 100 || name.chars().any(char::is_control) {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "Display name must be 1 to 100 characters without control characters.",
        ));
    }
    Ok(name)
}

fn validate_password_change(input: &PasswordInput) -> Result<()> {
    if input.current_password.is_empty() || input.current_password.len() > 1024 {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "Current password must be between 1 and 1024 bytes.",
        ));
    }
    if !(10..=1024).contains(&input.new_password.len()) {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "New password must be between 10 and 1024 bytes.",
        ));
    }
    Ok(())
}

async fn get_profile(State(state): State<App>, headers: HeaderMap) -> Result<Json<Profile>> {
    let token =
        session_id(&headers).ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    let profile = sqlx::query_as::<_, Profile>(
        "SELECT users.email, users.display_name FROM users JOIN sessions ON sessions.user_id = users.id \
         WHERE sessions.id = $1 AND sessions.expires_at > now() AND users.is_active",
    )
    .bind(token)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    Ok(Json(profile))
}

async fn put_profile(
    State(state): State<App>,
    headers: HeaderMap,
    body: std::result::Result<Json<ProfileInput>, JsonRejection>,
) -> Result<Json<Profile>> {
    let user = authenticated_user(&state, &headers).await?;
    let token =
        session_id(&headers).ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    let Json(input) = body.map_err(|_| AppError(StatusCode::BAD_REQUEST, "Invalid profile."))?;
    let name = validate_display_name(&input.display_name)?;
    let profile = sqlx::query_as::<_, Profile>(
        "UPDATE users SET display_name = $1 WHERE id = $2 AND is_active AND EXISTS \
         (SELECT 1 FROM sessions WHERE id = $3 AND user_id = users.id AND expires_at > now()) \
         RETURNING email, display_name",
    )
    .bind(name)
    .bind(user.id)
    .bind(token)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    Ok(Json(profile))
}

async fn change_password(
    State(state): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: std::result::Result<Json<PasswordInput>, JsonRejection>,
) -> Result<StatusCode> {
    limit_auth(&state, addr)?;
    let user = authenticated_user(&state, &headers).await?;
    let token =
        session_id(&headers).ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    let Json(input) =
        body.map_err(|_| AppError(StatusCode::BAD_REQUEST, "Invalid password change."))?;
    validate_password_change(&input)?;
    let mut tx = state.db.begin().await?;
    let hash: String = sqlx::query_scalar(
        "SELECT users.password_hash FROM users JOIN sessions ON sessions.user_id = users.id \
         WHERE users.id = $1 AND users.is_active AND sessions.id = $2 AND sessions.expires_at > now() \
         FOR UPDATE OF users",
    )
    .bind(user.id)
    .bind(token)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    let new_hash = tokio::task::spawn_blocking(move || {
        let valid = PasswordHash::new(&hash)
            .map(|parsed| {
                Argon2::default()
                    .verify_password(input.current_password.as_bytes(), &parsed)
                    .is_ok()
            })
            .unwrap_or(false);
        if !valid {
            return Ok(None);
        }
        Argon2::default()
            .hash_password(
                input.new_password.as_bytes(),
                &SaltString::generate(&mut OsRng),
            )
            .map(|hash| Some(hash.to_string()))
    })
    .await
    .map_err(|_| {
        AppError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not change password.",
        )
    })?
    .map_err(|_| {
        AppError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not change password.",
        )
    })?
    .ok_or(AppError(
        StatusCode::UNAUTHORIZED,
        "Current password is incorrect.",
    ))?;
    // Recheck the session after taking the user lock; a concurrent logout can revoke it.
    let updated = sqlx::query(
        "UPDATE users SET password_hash = $1 WHERE id = $2 AND is_active AND EXISTS \
         (SELECT 1 FROM sessions WHERE id = $3 AND user_id = users.id AND expires_at > now())",
    )
    .bind(new_hash)
    .bind(user.id)
    .bind(token)
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() != 1 {
        return Err(AppError(StatusCode::UNAUTHORIZED, "Please sign in."));
    }
    sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND id <> $2")
        .bind(user.id)
        .bind(token)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn logout(
    State(state): State<App>,
    headers: HeaderMap,
    Json(_): Json<Value>,
) -> Result<Response> {
    let user = authenticated_user(&state, &headers).await?;
    let token =
        session_id(&headers).ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
    sqlx::query("DELETE FROM sessions WHERE id = $1 AND user_id = $2")
        .bind(token)
        .bind(user.id)
        .execute(&state.db)
        .await?;
    let mut response = StatusCode::NO_CONTENT.into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie("", state.secure_cookie, 0)).expect("valid cookie"),
    );
    Ok(response)
}

async fn list_items(State(state): State<App>, headers: HeaderMap) -> Result<Json<Vec<Item>>> {
    let user = authenticated_user(&state, &headers).await?;
    let items = sqlx::query_as::<_, Item>(
        "SELECT id, kind, title, date, priority, notes, completed, details, created_at, updated_at \
         FROM items WHERE user_id = $1 ORDER BY created_at DESC",
    ).bind(user.id).fetch_all(&state.db).await?;
    Ok(Json(items))
}

async fn get_preferences(
    State(state): State<App>,
    headers: HeaderMap,
) -> Result<Json<Preferences>> {
    let user = authenticated_user(&state, &headers).await?;
    let colors: Option<Value> =
        sqlx::query_scalar("SELECT colors FROM user_preferences WHERE user_id = $1")
            .bind(user.id)
            .fetch_optional(&state.db)
            .await?;
    let preferences = match colors {
        Some(colors) => serde_json::from_value(json!({ "colors": colors })).map_err(|_| {
            AppError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Invalid stored preferences.",
            )
        })?,
        None => Preferences::default(),
    };
    Ok(Json(preferences))
}

async fn put_preferences(
    State(state): State<App>,
    headers: HeaderMap,
    body: std::result::Result<Json<Preferences>, JsonRejection>,
) -> Result<Json<Preferences>> {
    let user = authenticated_user(&state, &headers).await?;
    let Json(preferences) = body.map_err(|_| {
        AppError(
            StatusCode::BAD_REQUEST,
            "Expected colors with event, todo and admin hex strings.",
        )
    })?;
    preferences
        .validate()
        .map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    sqlx::query(
        "INSERT INTO user_preferences (user_id, colors) VALUES ($1, $2) \
         ON CONFLICT (user_id) DO UPDATE SET colors = EXCLUDED.colors",
    )
    .bind(user.id)
    .bind(serde_json::to_value(&preferences.colors).expect("colors serialize"))
    .execute(&state.db)
    .await?;
    Ok(Json(preferences))
}

// Serialize item mutations for a user, including parent checks and child insertion.
async fn lock_item_owner(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
) -> Result<()> {
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR UPDATE")
        .bind(user_id)
        .fetch_one(&mut **tx)
        .await?;
    Ok(())
}

async fn validate_parent(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    id: Uuid,
    input: &mut ItemInput,
) -> Result<()> {
    if input.details.get("entity_type").and_then(Value::as_str) != Some("activity") {
        return Ok(());
    }
    let parent_id = input
        .details
        .get("parent_id")
        .and_then(Value::as_str)
        .and_then(|value| Uuid::parse_str(value).ok())
        .ok_or(AppError(StatusCode::BAD_REQUEST, "Invalid parent ID."))?;
    if parent_id == id {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "An activity cannot be its own parent.",
        ));
    }
    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM items WHERE id = $1 AND user_id = $2 \
         AND kind = $3 AND details->>'entity_type' = 'record')",
    )
    .bind(parent_id)
    .bind(user_id)
    .bind(&input.kind)
    .fetch_one(&mut **tx)
    .await?;
    if !exists {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "Parent record not found for this category.",
        ));
    }
    input.details["parent_id"] = json!(parent_id.to_string());
    Ok(())
}

async fn has_children(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    id: Uuid,
) -> Result<bool> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM items WHERE user_id = $1 \
         AND details->>'entity_type' = 'activity' AND details->>'parent_id' = $2)",
    )
    .bind(user_id)
    .bind(id.to_string())
    .fetch_one(&mut **tx)
    .await?)
}

fn preserves_children(current_kind: &str, input: &ItemInput) -> bool {
    current_kind == input.kind
        && input.details.get("entity_type").and_then(Value::as_str) == Some("record")
}

fn check_item_version(
    headers: &HeaderMap,
    updated_at: chrono::DateTime<chrono::Utc>,
    required: bool,
) -> Result<()> {
    if required && !headers.contains_key("x-item-version") {
        return Err(AppError(StatusCode::PRECONDITION_REQUIRED, "Reload this loan before changing or deleting it."));
    }
    if let Some(version) = headers.get("x-item-version") {
        let expected = version
            .to_str()
            .ok()
            .and_then(|text| chrono::DateTime::parse_from_rfc3339(text).ok())
            .ok_or(AppError(StatusCode::BAD_REQUEST, "Invalid item version."))?;
        if expected != updated_at {
            return Err(AppError(
                StatusCode::CONFLICT,
                "This loan changed elsewhere. Reload and try again.",
            ));
        }
    }
    Ok(())
}

fn loan_history_locked(details: &Value) -> bool {
    details.get("history_locked").and_then(Value::as_str) == Some("1")
        || details.get("payments_made").and_then(Value::as_str)
            .and_then(|value| value.parse::<f64>().ok()).unwrap_or(0.0) > 0.0
}

fn loan_terms_changed(current: &Value, current_date: Option<chrono::NaiveDate>, input: &ItemInput) -> bool {
    if input.kind != "loan" { return true; }
    let number = |details: &Value, key: &str, fallback: f64| {
        details.get(key).and_then(Value::as_str).filter(|s| !s.is_empty())
            .and_then(|s| s.parse::<f64>().ok()).unwrap_or(fallback)
    };
    let normalized = |details: &Value| {
        let principal = number(details, "principal", 0.0);
        let price = number(details, "property_price", principal);
        let years = number(details, "years", 0.0);
        let months = match details.get("term_months").and_then(Value::as_str).filter(|s| !s.is_empty()) {
            Some(_) => years.round() * 12.0 + number(details, "term_months", 0.0),
            None => (years * 12.0).round(),
        };
        [
            price, number(details, "down_payment", 0.0), number(details, "interest", 0.0),
            months, number(details, "payment_day", 1.0), number(details, "extra_payment", 0.0),
            number(details, "property_tax_annual", 0.0), number(details, "home_insurance_annual", 0.0),
            number(details, "pmi_monthly", 0.0), number(details, "hoa_monthly", 0.0),
            number(details, "maintenance_monthly", 0.0),
        ]
    };
    let old_date = current.get("first_payment_date").and_then(Value::as_str)
        .filter(|value| !value.is_empty()).map(str::to_owned)
        .or_else(|| current_date.map(|date| date.to_string()));
    let new_date = input.details.get("first_payment_date").and_then(Value::as_str)
        .filter(|value| !value.is_empty()).map(str::to_owned)
        .or_else(|| input.date.clone().filter(|value| !value.is_empty()));
    normalized(current) != normalized(&input.details) || old_date.is_some_and(|date| Some(date) != new_date)
}

fn protect_loan_history(current: &Value, current_date: Option<chrono::NaiveDate>, input: &mut ItemInput) -> Result<()> {
    let locked = loan_history_locked(current);
    let unknown = current.get("payments_made").and_then(Value::as_str).map_or(true, str::is_empty);
    if !unknown && input.details.get("payments_made").and_then(Value::as_str).map_or(true, str::is_empty) {
        return Err(AppError(StatusCode::CONFLICT, "The recorded paid count cannot be removed. Enter a count to correct it."));
    }
    if input.kind != "loan" {
        return Err(AppError(StatusCode::CONFLICT, "A loan cannot be changed to another category."));
    }
    if (locked || unknown) && loan_terms_changed(current, current_date, input) {
        return Err(AppError(StatusCode::CONFLICT, "Loan terms cannot be changed after payments are recorded or before starting progress is saved. Create a new loan instead."));
    }
    if locked || loan_history_locked(&input.details) {
        input.details["history_locked"] = json!("1");
    } else {
        input.details.as_object_mut().unwrap().remove("history_locked");
    }
    Ok(())
}

async fn create_item(
    State(state): State<App>,
    headers: HeaderMap,
    Json(mut input): Json<ItemInput>,
) -> Result<(StatusCode, Json<Item>)> {
    let user = authenticated_user(&state, &headers).await?;
    let date = model::validate_item(&input).map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    if input.kind == "loan" && loan_history_locked(&input.details) {
        input.details["history_locked"] = json!("1");
    }
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    lock_item_owner(&mut tx, user.id).await?;
    validate_parent(&mut tx, user.id, id, &mut input).await?;
    let item = sqlx::query_as::<_, Item>(
        "INSERT INTO items (id, user_id, kind, title, date, priority, notes, completed, details) \
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) \
         RETURNING id, kind, title, date, priority, notes, completed, details, created_at, updated_at",
    ).bind(id).bind(user.id).bind(input.kind).bind(input.title.trim())
        .bind(date).bind(input.priority).bind(input.notes).bind(input.completed).bind(input.details)
        .fetch_one(&mut *tx).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(item)))
}

async fn update_item(
    State(state): State<App>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(mut input): Json<ItemInput>,
) -> Result<Json<Item>> {
    let user = authenticated_user(&state, &headers).await?;
    let date = model::validate_item(&input).map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    let mut tx = state.db.begin().await?;
    lock_item_owner(&mut tx, user.id).await?;
    let (current_kind, updated_at, current_details, current_date): (String, chrono::DateTime<chrono::Utc>, Value, Option<chrono::NaiveDate>) =
        sqlx::query_as("SELECT kind, updated_at, details, date FROM items WHERE id = $1 AND user_id = $2")
            .bind(id)
            .bind(user.id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(AppError(StatusCode::NOT_FOUND, "Item not found."))?;
    check_item_version(&headers, updated_at, current_kind == "loan" || input.kind == "loan")?;
    if current_kind == "loan" {
        protect_loan_history(&current_details, current_date, &mut input)?;
    } else if input.kind == "loan" && loan_history_locked(&input.details) {
        input.details["history_locked"] = json!("1");
    }
    if !preserves_children(&current_kind, &input) && has_children(&mut tx, user.id, id).await? {
        return Err(AppError(
            StatusCode::CONFLICT,
            "Cannot change a record with linked activities.",
        ));
    }
    validate_parent(&mut tx, user.id, id, &mut input).await?;
    let item = sqlx::query_as::<_, Item>(
        "UPDATE items SET kind=$1, title=$2, date=$3, priority=$4, notes=$5, completed=$6, \
         details=$7, updated_at=now() WHERE id=$8 AND user_id=$9 \
         RETURNING id, kind, title, date, priority, notes, completed, details, created_at, updated_at",
    ).bind(input.kind).bind(input.title.trim()).bind(date).bind(input.priority)
        .bind(input.notes).bind(input.completed).bind(input.details).bind(id).bind(user.id)
        .fetch_optional(&mut *tx).await?
        .ok_or(AppError(StatusCode::NOT_FOUND, "Item not found."))?;
    tx.commit().await?;
    Ok(Json(item))
}

async fn delete_item(
    State(state): State<App>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
) -> Result<StatusCode> {
    let user = authenticated_user(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    lock_item_owner(&mut tx, user.id).await?;
    let current: Option<(String, chrono::DateTime<chrono::Utc>)> =
        sqlx::query_as("SELECT kind, updated_at FROM items WHERE id = $1 AND user_id = $2")
            .bind(id)
            .bind(user.id)
            .fetch_optional(&mut *tx)
            .await?;
    let (kind, updated_at) = current.ok_or(AppError(StatusCode::NOT_FOUND, "Item not found."))?;
    check_item_version(&headers, updated_at, kind == "loan")?;
    if has_children(&mut tx, user.id, id).await? {
        return Err(AppError(
            StatusCode::CONFLICT,
            "Cannot delete a record with linked activities. Delete or move the activities first.",
        ));
    }
    let result = sqlx::query("DELETE FROM items WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError(StatusCode::NOT_FOUND, "Item not found."));
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ShoppingDelete {
    ids: Vec<Uuid>,
    list: String,
}

async fn delete_shopping_items(
    State(state): State<App>,
    headers: HeaderMap,
    Json(input): Json<ShoppingDelete>,
) -> Result<Json<Vec<Uuid>>> {
    let user = authenticated_user(&state, &headers).await?;
    if input.ids.is_empty() || input.ids.len() > 10_000 {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "Choose between 1 and 10,000 shopping items.",
        ));
    }
    if input.list.is_empty() || input.list.len() > 500 || input.list.contains('\0') {
        return Err(AppError(
            StatusCode::BAD_REQUEST,
            "Invalid shopping list name.",
        ));
    }
    let mut tx = state.db.begin().await?;
    lock_item_owner(&mut tx, user.id).await?;
    let deleted = delete_owned_shopping(&mut tx, user.id, &input.ids, &input.list).await?;
    tx.commit().await?;
    Ok(Json(deleted))
}

async fn delete_owned_shopping(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    ids: &[Uuid],
    list: &str,
) -> std::result::Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar(
        "DELETE FROM items WHERE user_id = $1 AND kind = 'shopping' AND id = ANY($2) \
         AND COALESCE(NULLIF(BTRIM(details->>'list'), ''), 'Shopping list') = $3 RETURNING id",
    )
    .bind(user_id)
    .bind(ids)
    .bind(list)
    .fetch_all(&mut **tx)
    .await
}

#[cfg(test)]
mod grouped_tests {
    use super::*;

    #[test]
    fn item_version_detects_stale_and_invalid_updates() {
        let timestamp = chrono::DateTime::parse_from_rfc3339("2026-12-21T20:00:00.123456Z")
            .unwrap()
            .with_timezone(&chrono::Utc);
        let mut headers = HeaderMap::new();
        assert!(check_item_version(&headers, timestamp, false).is_ok());
        assert_eq!(check_item_version(&headers, timestamp, true).unwrap_err().0, StatusCode::PRECONDITION_REQUIRED);
        headers.insert(
            "x-item-version",
            HeaderValue::from_static("2026-12-21T20:00:00.123456Z"),
        );
        assert!(check_item_version(&headers, timestamp, true).is_ok());
        headers.insert(
            "x-item-version",
            HeaderValue::from_static("2026-12-21T20:00:00Z"),
        );
        assert_eq!(
            check_item_version(&headers, timestamp, true).unwrap_err().0,
            StatusCode::CONFLICT
        );
        headers.insert("x-item-version", HeaderValue::from_static("invalid"));
        assert_eq!(
            check_item_version(&headers, timestamp, true).unwrap_err().0,
            StatusCode::BAD_REQUEST
        );
    }

    #[test]
    fn paid_loan_history_cannot_be_rewritten_or_unlocked() {
        let current = json!({"principal":"10000","interest":"4","years":"10",
            "first_payment_date":"2026-01-15","payment_day":"31","payments_made":"2"});
        let mut input = activity(Uuid::new_v4(), "loan");
        input.details = current.clone();
        input.details["interest"] = json!("5");
        assert_eq!(protect_loan_history(&current, None, &mut input).unwrap_err().0, StatusCode::CONFLICT);
        input.details = current.clone();
        input.details["first_payment_date"] = json!("2026-01-31");
        assert!(protect_loan_history(&current, None, &mut input).is_err());
        input.details = current.clone();
        input.details["payments_made"] = json!("0");
        protect_loan_history(&current, None, &mut input).unwrap();
        assert_eq!(input.details["history_locked"], "1");
        let corrected = input.details.clone();
        input.details["history_locked"] = json!("");
        input.details["interest"] = json!("5");
        assert!(protect_loan_history(&corrected, None, &mut input).is_err());
        input.details = corrected.clone();
        input.details["payments_made"] = json!("");
        assert!(protect_loan_history(&corrected, None, &mut input).is_err());
        input.details = corrected.clone();
        input.details["property_price"] = json!("10000.00");
        input.details["term_months"] = json!("0");
        assert!(protect_loan_history(&corrected, None, &mut input).is_ok());
        let mut legacy = current.clone();
        legacy.as_object_mut().unwrap().remove("payments_made");
        input.details = legacy.clone();
        input.details["interest"] = json!("5");
        assert!(protect_loan_history(&legacy, None, &mut input).is_err());
        input.details = legacy.clone();
        input.details["payments_made"] = json!("2");
        assert!(protect_loan_history(&legacy, None, &mut input).is_ok());
    }

    fn activity(parent: Uuid, kind: &str) -> ItemInput {
        ItemInput {
            kind: kind.into(),
            title: "Activity".into(),
            date: None,
            priority: "medium".into(),
            notes: String::new(),
            completed: false,
            details: json!({"entity_type":"activity","parent_id":parent.to_string(),"activity_type":"other"}),
        }
    }

    #[test]
    fn parent_with_children_cannot_change_kind_or_type() {
        let mut input = activity(Uuid::new_v4(), "vehicle");
        assert!(!preserves_children("vehicle", &input));
        input.details = json!({"entity_type":"record"});
        assert!(preserves_children("vehicle", &input));
        assert!(!preserves_children("pet", &input));
        input.details = json!({});
        assert!(!preserves_children("vehicle", &input));
    }

    // Set TEST_DATABASE_URL to exercise the relationship queries against PostgreSQL.
    #[tokio::test]
    async fn relationship_queries_enforce_owner_kind_and_parent_type() {
        let url = match std::env::var("TEST_DATABASE_URL") {
            Ok(url) => url,
            Err(_) => return,
        };
        let pool = PgPoolOptions::new()
            .max_connections(1)
            .connect(&url)
            .await
            .unwrap();
        let mut tx = pool.begin().await.unwrap();
        sqlx::raw_sql(
            "CREATE TEMP TABLE users (id UUID PRIMARY KEY) ON COMMIT DROP;
             CREATE TEMP TABLE items (id UUID PRIMARY KEY, user_id UUID NOT NULL, kind TEXT NOT NULL, details JSONB NOT NULL) ON COMMIT DROP;"
        ).execute(&mut *tx).await.unwrap();
        let owner = Uuid::new_v4();
        let other = Uuid::new_v4();
        let parent = Uuid::new_v4();
        let child = Uuid::new_v4();
        sqlx::query("INSERT INTO users VALUES ($1), ($2)")
            .bind(owner)
            .bind(other)
            .execute(&mut *tx)
            .await
            .unwrap();
        lock_item_owner(&mut tx, owner).await.unwrap();
        sqlx::query("INSERT INTO items VALUES ($1, $2, 'vehicle', $3)")
            .bind(parent)
            .bind(owner)
            .bind(json!({"entity_type":"record"}))
            .execute(&mut *tx)
            .await
            .unwrap();
        let mut input = activity(parent, "vehicle");
        assert!(validate_parent(&mut tx, owner, child, &mut input)
            .await
            .is_ok());
        assert!(validate_parent(&mut tx, other, child, &mut input)
            .await
            .is_err());
        assert!(validate_parent(&mut tx, owner, parent, &mut input)
            .await
            .is_err());
        let mut wrong_kind = activity(parent, "pet");
        assert!(validate_parent(&mut tx, owner, child, &mut wrong_kind)
            .await
            .is_err());
        sqlx::query("INSERT INTO items VALUES ($1, $2, 'vehicle', $3)")
            .bind(child)
            .bind(owner)
            .bind(&input.details)
            .execute(&mut *tx)
            .await
            .unwrap();
        assert!(has_children(&mut tx, owner, parent).await.unwrap());
        assert!(!has_children(&mut tx, other, parent).await.unwrap());
        let mut nested = activity(child, "vehicle");
        assert!(validate_parent(&mut tx, owner, Uuid::new_v4(), &mut nested)
            .await
            .is_err());
        let own_shopping = Uuid::new_v4();
        let other_shopping = Uuid::new_v4();
        let moved_shopping = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO items VALUES ($1, $2, 'shopping', '{}'), ($3, $4, 'shopping', '{}'), \
             ($5, $2, 'shopping', '{\"list\":\"Other\"}')",
        )
        .bind(own_shopping)
        .bind(owner)
        .bind(other_shopping)
        .bind(other)
        .bind(moved_shopping)
        .execute(&mut *tx)
        .await
        .unwrap();
        let deleted = delete_owned_shopping(
            &mut tx,
            owner,
            &[own_shopping, other_shopping, parent, moved_shopping],
            "Shopping list",
        )
        .await
        .unwrap();
        assert_eq!(deleted, vec![own_shopping]);
        let remaining: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM items WHERE id = ANY($1)")
            .bind(&[other_shopping, parent, moved_shopping][..])
            .fetch_one(&mut *tx)
            .await
            .unwrap();
        assert_eq!(remaining, 3);
        tx.rollback().await.unwrap();
    }
}

#[tokio::main]
async fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();
    let config = Config::from_env()?;
    let db = PgPoolOptions::new()
        .max_connections(10)
        .connect(&config.database_url)
        .await?;
    let mut tx = db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(BOOTSTRAP_LOCK)
        .execute(&mut *tx)
        .await?;
    sqlx::raw_sql(
        "CREATE TABLE IF NOT EXISTS users (
            id UUID PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL
        );
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS app_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            registration_open BOOLEAN NOT NULL DEFAULT TRUE
        );
        INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
        CREATE TABLE IF NOT EXISTS sessions (
            id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS user_preferences (
            user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            colors JSONB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS items (
            id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind TEXT NOT NULL, title TEXT NOT NULL, date DATE, priority TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT '', completed BOOLEAN NOT NULL DEFAULT FALSE,
            details JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS items_user_id_idx ON items(user_id);
        CREATE INDEX IF NOT EXISTS items_parent_idx ON items(user_id, (details->>'parent_id'))
            WHERE details->>'entity_type' = 'activity';
        DELETE FROM sessions WHERE expires_at <= now();",
    )
    .execute(&mut *tx)
    .await?;
    let admins: Vec<(String, bool)> =
        sqlx::query_as("SELECT email, is_active FROM users WHERE is_admin")
            .fetch_all(&mut *tx)
            .await?;
    match &config.admin {
        Some(admin) => {
            if admins
                .iter()
                .any(|(email, active)| email != &admin.email || !active)
                || admins.len() > 1
            {
                return Err(
                    "Existing administrator does not match ADMIN_EMAIL or is disabled".into(),
                );
            }
            if admins.is_empty() {
                let exists: bool =
                    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE email = $1)")
                        .bind(&admin.email)
                        .fetch_one(&mut *tx)
                        .await?;
                if exists {
                    return Err("ADMIN_EMAIL belongs to an existing non-admin account; refusing to promote it".into());
                }
                let password = admin.password.clone();
                let hash = tokio::task::spawn_blocking(move || {
                    Argon2::default()
                        .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
                        .map(|hash| hash.to_string())
                })
                .await
                .map_err(|_| "Could not bootstrap administrator")?
                .map_err(|_| "Could not bootstrap administrator")?;
                sqlx::query("INSERT INTO users (id, email, password_hash, is_admin) VALUES ($1, $2, $3, TRUE)")
                    .bind(Uuid::new_v4()).bind(&admin.email).bind(hash)
                    .execute(&mut *tx).await?;
            }
        }
        None if !admins.is_empty() => {
            return Err("ADMIN_EMAIL and ADMIN_BOOTSTRAP_PASSWORD are required for the existing administrator".into());
        }
        None => {}
    }
    tx.commit().await?;
    let state = Arc::new(AppState {
        db,
        secure_cookie: config.secure_cookie,
        auth_limiter: RateLimiter::new(config.auth_requests_per_minute),
    });
    let api = Router::new()
        .route("/api/register", post(register))
        .route("/api/login", post(login))
        .route("/api/logout", post(logout))
        .route("/api/me", get(me))
        .route("/api/profile", get(get_profile).put(put_profile))
        .route("/api/profile/password", put(change_password))
        .route(
            "/api/preferences",
            get(get_preferences).put(put_preferences),
        )
        .route("/api/admin", get(admin_overview))
        .route("/api/admin/registration", put(set_registration))
        .route("/api/admin/users/:id", put(set_account_status))
        .route("/api/items", get(list_items).post(create_item))
        .route("/api/shopping/delete", post(delete_shopping_items))
        .route(
            "/api/items/:id",
            axum::routing::put(update_item).delete(delete_item),
        )
        .layer(DefaultBodyLimit::max(4 * 1024 * 1024))
        .layer(middleware::from_fn(no_store));
    let static_files = get_service(ServeDir::new("public").append_index_html_on_directories(true))
        .layer(CompressionLayer::new());
    let app = api
        .layer(TraceLayer::new_for_http())
        .with_state(state)
        .fallback_service(static_files)
        .layer(middleware::from_fn_with_state(
            config.secure_cookie,
            security_headers,
        ));
    let listener = tokio::net::TcpListener::bind(config.address).await?;
    println!("Daymark is listening on {}", config.address);
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
