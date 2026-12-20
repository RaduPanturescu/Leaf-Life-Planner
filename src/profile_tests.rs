use super::*;

#[test]
fn profile_validation_and_strict_inputs() {
    assert_eq!(validate_display_name("  Maria  ").unwrap(), "Maria");
    assert!(validate_display_name(" \n ").is_err());
    assert!(validate_display_name("A\nB").is_err());
    assert!(validate_display_name(&"é".repeat(100)).is_ok());
    assert!(validate_display_name(&"a".repeat(101)).is_err());
    assert!(
        serde_json::from_value::<ProfileInput>(json!({"display_name":"A","id":"other"})).is_err()
    );
    assert!(serde_json::from_value::<PasswordInput>(
        json!({"current_password":"old","new_password":"new","user_id":"other"})
    )
    .is_err());
    let input = |current: &str, new: &str| PasswordInput {
        current_password: current.into(),
        new_password: new.into(),
    };
    assert!(validate_password_change(&input("old", "1234567890")).is_ok());
    assert!(validate_password_change(&input("", "1234567890")).is_err());
    assert!(validate_password_change(&input("old", "123456789")).is_err());
    assert!(validate_password_change(&input("old", &"é".repeat(513))).is_err());
}

fn headers_for(id: Uuid) -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert(
        header::COOKIE,
        HeaderValue::from_str(&format!("daymark_session={id}")).unwrap(),
    );
    headers
}

// TEST_DATABASE_URL must point to a dedicated test database; only temporary tables are used.
#[tokio::test]
async fn profile_isolation_password_and_session_revocation() {
    let url = match std::env::var("TEST_DATABASE_URL") {
        Ok(url) => url,
        Err(_) => return,
    };
    let db = PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .unwrap();
    sqlx::raw_sql(
        "CREATE TEMP TABLE users (id UUID PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL,
            is_admin BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE,
            display_name TEXT NOT NULL DEFAULT '');
         CREATE TEMP TABLE sessions (id UUID PRIMARY KEY, user_id UUID NOT NULL, expires_at TIMESTAMPTZ NOT NULL);",
    ).execute(&db).await.unwrap();
    let state = Arc::new(AppState {
        db,
        secure_cookie: false,
        auth_limiter: RateLimiter::new(100),
    });
    let owner = Uuid::new_v4();
    let other = Uuid::new_v4();
    let token = Uuid::new_v4();
    let old_session = Uuid::new_v4();
    let other_session = Uuid::new_v4();
    let hash = Argon2::default()
        .hash_password(b"old password", &SaltString::generate(&mut OsRng))
        .unwrap()
        .to_string();
    sqlx::query("INSERT INTO users (id,email,password_hash) VALUES ($1,'owner@example.com',$3),($2,'other@example.com',$3)")
        .bind(owner).bind(other).bind(&hash).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO sessions VALUES ($1,$4,now()+interval '1 day'),($2,$4,now()+interval '1 day'),($3,$5,now()+interval '1 day')")
        .bind(token).bind(old_session).bind(other_session).bind(owner).bind(other).execute(&state.db).await.unwrap();
    let headers = headers_for(token);
    let Json(profile) = put_profile(
        State(state.clone()),
        headers.clone(),
        Ok(Json(ProfileInput {
            display_name: "  Owner  ".into(),
        })),
    )
    .await
    .unwrap();
    assert_eq!(profile.display_name, "Owner");
    let Json(other_profile) = get_profile(State(state.clone()), headers_for(other_session))
        .await
        .unwrap();
    assert_eq!(other_profile.display_name, "");
    assert_eq!(other_profile.email, "other@example.com");
    let addr = ConnectInfo("127.0.0.1:1234".parse().unwrap());
    let wrong = change_password(
        State(state.clone()),
        addr,
        headers.clone(),
        Ok(Json(PasswordInput {
            current_password: "wrong".into(),
            new_password: "new password".into(),
        })),
    )
    .await;
    assert!(matches!(wrong, Err(AppError(StatusCode::UNAUTHORIZED, _))));
    assert!(authenticated_user(&state, &headers_for(old_session))
        .await
        .is_ok());
    let addr = ConnectInfo("127.0.0.1:1234".parse().unwrap());
    assert_eq!(
        change_password(
            State(state.clone()),
            addr,
            headers.clone(),
            Ok(Json(PasswordInput {
                current_password: "old password".into(),
                new_password: "new password".into(),
            }))
        )
        .await
        .unwrap(),
        StatusCode::NO_CONTENT
    );
    assert!(authenticated_user(&state, &headers).await.is_ok());
    assert!(authenticated_user(&state, &headers_for(old_session))
        .await
        .is_err());
    assert!(authenticated_user(&state, &headers_for(other_session))
        .await
        .is_ok());
    let new_hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id=$1")
        .bind(owner)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_ne!(hash, new_hash);
    assert!(Argon2::default()
        .verify_password(b"new password", &PasswordHash::new(&new_hash).unwrap())
        .is_ok());
    let stale_login = start_session(
        &state,
        User {
            id: owner,
            email: "owner@example.com".into(),
            is_admin: false,
        },
        Some(&hash),
    )
    .await;
    assert!(matches!(
        stale_login,
        Err(AppError(StatusCode::UNAUTHORIZED, _))
    ));
}
