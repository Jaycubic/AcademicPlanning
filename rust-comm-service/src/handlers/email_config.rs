// src/handlers/email_config.rs
// Uses sqlx runtime API (no compile-time macros) so no .env parsing at build time.

use actix_web::{web, HttpResponse};
use lettre::{
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, Tokio1Executor,
};
use uuid::Uuid;

use crate::{
    cache,
    handlers::AppState,
    models::{
        AppError, AppResult,
        CreateEmailConfigRequest, UpdateEmailConfigRequest,
        EmailConfigPublic, EmailAuth,
    },
};

const CACHE_KEY: &str = "comm:email_configs";
const CACHE_TTL:  u64  = 300; // 5 minutes

// ─── LIST ────────────────────────────────────────────────────────────────────
pub async fn list(state: web::Data<AppState>) -> AppResult<HttpResponse> {
    let db = state.db.clone();
    let configs = cache::get_or_set::<Vec<EmailConfigPublic>, _, _>(
        &state.redis, CACHE_KEY, CACHE_TTL, || async move {
            let rows = sqlx::query_as::<_, EmailConfigPublic>(
                "SELECT id, label, email_user, from_name, is_default, is_active, created_by, created_at
                 FROM app.email_configurations
                 ORDER BY created_at DESC"
            )
            .fetch_all(&db)
            .await?;
            Ok(rows)
        }
    ).await?;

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
    let new_id     = Uuid::new_v4();

    if is_default {
        sqlx::query("UPDATE app.email_configurations SET is_default = false")
            .execute(&state.db)
            .await?;
    }

    sqlx::query(
        "INSERT INTO app.email_configurations
           (id, label, email_user, email_pass, from_name, is_default, is_active, created_by, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,true,$7,NOW(),NOW())"
    )
    .bind(new_id)
    .bind(&body.label)
    .bind(&body.email_user)
    .bind(crate::mail_security::protect(&body.email_pass, crate::mail_security::key_from_env())?)
    .bind(body.from_name.as_deref().unwrap_or("Academic Planning System"))
    .bind(is_default)
    .bind(body.created_by.as_deref().unwrap_or("admin"))
    .execute(&state.db)
    .await?;

    cache::invalidate(&state.redis, &[CACHE_KEY]).await.ok();

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "message": "Email configuration saved",
        "id": new_id
    })))
}

// ─── UPDATE ──────────────────────────────────────────────────────────────────
pub async fn update(
    state: web::Data<AppState>,
    path:  web::Path<Uuid>,
    body:  web::Json<UpdateEmailConfigRequest>,
) -> AppResult<HttpResponse> {
    let id = path.into_inner();
    sqlx::query(
        "UPDATE app.email_configurations
         SET label     = COALESCE($1, label),
             from_name = COALESCE($2, from_name),
             is_active = COALESCE($3, is_active),
             updated_at = NOW()
         WHERE id = $4"
    )
    .bind(body.label.as_deref())
    .bind(body.from_name.as_deref())
    .bind(body.is_active)
    .bind(id)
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
    sqlx::query("UPDATE app.email_configurations SET is_default = false")
        .execute(&state.db)
        .await?;
    sqlx::query("UPDATE app.email_configurations SET is_default = true WHERE id = $1")
        .bind(id)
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
    sqlx::query("DELETE FROM app.email_configurations WHERE id = $1")
        .bind(id)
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
    let row = sqlx::query_as::<_, EmailAuth>(
        "SELECT id, email_user, email_pass, from_name
         FROM app.email_configurations WHERE id = $1"
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Config not found".into()))?;

    let password = crate::mail_security::reveal(&row.email_pass, crate::mail_security::key_from_env())?;
    verify_smtp(&row.email_user, &password).await?;
    Ok(HttpResponse::Ok().json(serde_json::json!({
        "success": true,
        "message": "SMTP connection verified successfully"
    })))
}

// ─── Internal: verify SMTP ───────────────────────────────────────────────────
pub async fn verify_smtp(user: &str, pass: &str) -> AppResult<()> {
    let creds = Credentials::new(user.to_string(), pass.to_string());
    let transport: AsyncSmtpTransport<Tokio1Executor> =
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay("smtp.gmail.com")
            .map_err(|e| AppError::Email(e.to_string()))?
            .port(587)
            .credentials(creds)
            .build();

    transport
        .test_connection()
        .await
        .map_err(|e| AppError::Email(format!("SMTP test failed: {e}")))?;
    Ok(())
}
