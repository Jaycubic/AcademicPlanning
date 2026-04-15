// src/handlers/email_config.rs
// CRUD for app.email_configurations.
// Authenticates with X-Internal-Key before every write operation.

use actix_web::{web, HttpResponse};
use lettre::{
    transport::smtp::authentication::Credentials, AsyncSmtpTransport, AsyncTransport,
    Tokio1Executor,
};
use uuid::Uuid;

use crate::{
    cache,
    handlers::AppState,
    models::{
        AppResult,
        CreateEmailConfigRequest, UpdateEmailConfigRequest, EmailConfigPublic,
    },
};

const CACHE_KEY: &str = "comm:email_configs";
const CACHE_TTL:  u64  = 300; // 5 minutes

// ─── LIST ────────────────────────────────────────────────────────────────────
pub async fn list(state: web::Data<AppState>) -> AppResult<HttpResponse> {
    let configs = cache::get_or_set(&state.redis, CACHE_KEY, CACHE_TTL, || async {
        let rows = sqlx::query_as!(
            EmailConfigPublic,
            r#"SELECT id, label, email_user, from_name, is_default, is_active, created_by, created_at
               FROM app.email_configurations
               ORDER BY created_at DESC"#
        )
        .fetch_all(&state.db)
        .await?;
        Ok(rows)
    })
    .await?;

    Ok(HttpResponse::Ok().json(configs))
}

// ─── CREATE ──────────────────────────────────────────────────────────────────
pub async fn create(
    state: web::Data<AppState>,
    body:  web::Json<CreateEmailConfigRequest>,
) -> AppResult<HttpResponse> {
    // Verify SMTP credentials before persisting
    verify_smtp(&body.email_user, &body.email_pass).await?;

    let is_default = body.is_default.unwrap_or(false);

    // Unset other defaults if this one is marked default
    if is_default {
        sqlx::query!("UPDATE app.email_configurations SET is_default = false")
            .execute(&state.db)
            .await?;
    }

    let row = sqlx::query!(
        r#"INSERT INTO app.email_configurations
             (id, label, email_user, email_pass, from_name, is_default, is_active, created_by, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,true,$7,NOW(),NOW())
           RETURNING id"#,
        Uuid::new_v4(),
        body.label,
        body.email_user,
        body.email_pass,
        body.from_name.as_deref().unwrap_or("Academic Planning System"),
        is_default,
        body.created_by.as_deref().unwrap_or("admin"),
    )
    .fetch_one(&state.db)
    .await?;

    cache::invalidate(&state.redis, &[CACHE_KEY]).await.ok();

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "message": "Email configuration saved",
        "id": row.id
    })))
}

// ─── UPDATE ──────────────────────────────────────────────────────────────────
pub async fn update(
    state:   web::Data<AppState>,
    path:    web::Path<Uuid>,
    body:    web::Json<UpdateEmailConfigRequest>,
) -> AppResult<HttpResponse> {
    let id = path.into_inner();

    sqlx::query!(
        r#"UPDATE app.email_configurations
           SET label     = COALESCE($1, label),
               from_name = COALESCE($2, from_name),
               is_active = COALESCE($3, is_active),
               updated_at = NOW()
           WHERE id = $4"#,
        body.label.as_deref(),
        body.from_name.as_deref(),
        body.is_active,
        id,
    )
    .execute(&state.db)
    .await?;

    cache::invalidate(&state.redis, &[CACHE_KEY]).await.ok();
    Ok(HttpResponse::Ok().json(serde_json::json!({ "message": "Updated successfully" })))
}

// ─── SET DEFAULT ─────────────────────────────────────────────────────────────
pub async fn set_default(
    state: web::Data<AppState>,
    path:  web::Path<Uuid>,
) -> AppResult<HttpResponse> {
    let id = path.into_inner();
    sqlx::query!("UPDATE app.email_configurations SET is_default = false")
        .execute(&state.db)
        .await?;
    sqlx::query!("UPDATE app.email_configurations SET is_default = true WHERE id = $1", id)
        .execute(&state.db)
        .await?;

    cache::invalidate(&state.redis, &[CACHE_KEY]).await.ok();
    Ok(HttpResponse::Ok().json(serde_json::json!({ "message": "Default updated" })))
}

// ─── DELETE ──────────────────────────────────────────────────────────────────
pub async fn delete(
    state: web::Data<AppState>,
    path:  web::Path<Uuid>,
) -> AppResult<HttpResponse> {
    let id = path.into_inner();
    sqlx::query!("DELETE FROM app.email_configurations WHERE id = $1", id)
        .execute(&state.db)
        .await?;

    cache::invalidate(&state.redis, &[CACHE_KEY]).await.ok();
    Ok(HttpResponse::Ok().json(serde_json::json!({ "message": "Deleted successfully" })))
}

// ─── TEST SMTP ───────────────────────────────────────────────────────────────
pub async fn test(
    state: web::Data<AppState>,
    path:  web::Path<Uuid>,
) -> AppResult<HttpResponse> {
    let id = path.into_inner();
    let row = sqlx::query!(
        "SELECT email_user, email_pass FROM app.email_configurations WHERE id = $1",
        id
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| crate::models::AppError::NotFound("Config not found".into()))?;

    verify_smtp(&row.email_user, &row.email_pass).await?;
    Ok(HttpResponse::Ok().json(serde_json::json!({
        "success": true,
        "message": "SMTP connection verified successfully"
    })))
}

// ─── Internal: verify SMTP credentials ───────────────────────────────────────
pub async fn verify_smtp(user: &str, pass: &str) -> AppResult<()> {
    let creds = Credentials::new(user.to_string(), pass.to_string());
    let transport = AsyncSmtpTransport::<Tokio1Executor>::starttls_relay("smtp.gmail.com")
        .map_err(|e| crate::models::AppError::Email(e.to_string()))?
        .port(587)
        .credentials(creds)
        .build();

    transport
        .test_connection()
        .await
        .map_err(|e| crate::models::AppError::Email(format!("SMTP test failed: {e}")))?;

    Ok(())
}
