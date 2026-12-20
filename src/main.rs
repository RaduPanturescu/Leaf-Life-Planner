mod config;
mod limit;
mod model;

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
use model::{AccountStatus, AdminUser, Credentials, Item, ItemInput, RegistrationSetting, User};
use serde::Serialize;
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

async fn start_session(state: &App, user: User) -> Result<Response> {
    let token = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    let user = sqlx::query_as::<_, User>(
        "SELECT id, email, is_admin FROM users WHERE id = $1 AND is_active FOR UPDATE",
    )
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError(StatusCode::UNAUTHORIZED, "Please sign in."))?;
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
    .bind(hash)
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
    start_session(&state, user).await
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
    let verified = tokio::task::spawn_blocking(move || {
        PasswordHash::new(&hash)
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

async fn create_item(
    State(state): State<App>,
    headers: HeaderMap,
    Json(input): Json<ItemInput>,
) -> Result<(StatusCode, Json<Item>)> {
    let user = authenticated_user(&state, &headers).await?;
    let date = model::validate_item(&input).map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    let item = sqlx::query_as::<_, Item>(
        "INSERT INTO items (id, user_id, kind, title, date, priority, notes, completed, details) \
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) \
         RETURNING id, kind, title, date, priority, notes, completed, details, created_at, updated_at",
    ).bind(Uuid::new_v4()).bind(user.id).bind(input.kind).bind(input.title.trim())
        .bind(date).bind(input.priority).bind(input.notes).bind(input.completed).bind(input.details)
        .fetch_one(&state.db).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

async fn update_item(
    State(state): State<App>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(input): Json<ItemInput>,
) -> Result<Json<Item>> {
    let user = authenticated_user(&state, &headers).await?;
    let date = model::validate_item(&input).map_err(|e| AppError(StatusCode::BAD_REQUEST, e))?;
    let item = sqlx::query_as::<_, Item>(
        "UPDATE items SET kind=$1, title=$2, date=$3, priority=$4, notes=$5, completed=$6, \
         details=$7, updated_at=now() WHERE id=$8 AND user_id=$9 \
         RETURNING id, kind, title, date, priority, notes, completed, details, created_at, updated_at",
    ).bind(input.kind).bind(input.title.trim()).bind(date).bind(input.priority)
        .bind(input.notes).bind(input.completed).bind(input.details).bind(id).bind(user.id)
        .fetch_optional(&state.db).await?
        .ok_or(AppError(StatusCode::NOT_FOUND, "Item not found."))?;
    Ok(Json(item))
}

async fn delete_item(
    State(state): State<App>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
) -> Result<StatusCode> {
    let user = authenticated_user(&state, &headers).await?;
    let result = sqlx::query("DELETE FROM items WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(user.id)
        .execute(&state.db)
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError(StatusCode::NOT_FOUND, "Item not found."));
    }
    Ok(StatusCode::NO_CONTENT)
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
        CREATE TABLE IF NOT EXISTS app_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            registration_open BOOLEAN NOT NULL DEFAULT TRUE
        );
        INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
        CREATE TABLE IF NOT EXISTS sessions (
            id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS items (
            id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind TEXT NOT NULL, title TEXT NOT NULL, date DATE, priority TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT '', completed BOOLEAN NOT NULL DEFAULT FALSE,
            details JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS items_user_id_idx ON items(user_id);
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
        .route("/api/admin", get(admin_overview))
        .route("/api/admin/registration", put(set_registration))
        .route("/api/admin/users/:id", put(set_account_status))
        .route("/api/items", get(list_items).post(create_item))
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
