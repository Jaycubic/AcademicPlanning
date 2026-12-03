// src/handlers/send_email.rs
// Concurrent email send — inserts pending log, spawns SMTP task, returns immediately.
// Uses sqlx runtime API — no compile-time DB check needed.

use actix_web::{web, HttpResponse};
use chrono::Utc;
use lettre::{
    message::header::ContentType,
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    cache,
    handlers::AppState,
    models::{AppError, AppResult, EmailAuth, SendEmailRequest, SendEmailResponse},
};

pub async fn send(
    state: web::Data<AppState>,
    body:  web::Json<SendEmailRequest>,
) -> AppResult<HttpResponse> {
    // ── Validate ──────────────────────────────────────────────────────────────
    if body.recipient_email.is_empty() || body.email_subject.is_empty() || body.email_body.is_empty() {
        return Err(AppError::BadRequest(
            "recipient_email, email_subject, and email_body are required".into(),
        ));
    }

    // ── Resolve email config ──────────────────────────────────────────────────
    let cfg = resolve_email_config(&state.db, body.email_config_id).await?;
    // Read the password before logging the attempt, so a key problem never leaves a log stuck on "pending".
    let email_pass  = crate::mail_security::reveal(&cfg.email_pass, crate::mail_security::key_from_env())?;

    // ── INSERT pending log ────────────────────────────────────────────────────
    let log_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO app.student_communication_logs
           (id, student_id, student_name, batch, snapshot_id,
            message_type_code, message_type_label, email_subject, email_body,
            shortfall_included, shortfall_text, sender, email_config_id,
            sender_email, recipient_email, delivery_status, sent_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending',NULL,NOW())"
    )
    .bind(log_id)
    .bind(&body.student_id)
    .bind(&body.student_name)
    .bind(&body.batch)
    .bind(body.snapshot_id)
    .bind(&body.message_type_code)
    .bind(body.message_type_label.as_deref())
    .bind(&body.email_subject)
    .bind(&body.email_body)
    .bind(body.shortfall_included)
    .bind(body.shortfall_text.as_deref())
    .bind(body.sender.as_deref().unwrap_or("system"))
    .bind(cfg.id)
    .bind(&cfg.email_user)
    .bind(&body.recipient_email)
    .execute(&state.db)
    .await?;

    // ── Spawn SMTP task — non-blocking ────────────────────────────────────────
    let db_clone    = state.db.clone();
    let redis_clone = state.redis.clone();
    let student_id  = body.student_id.clone();
    let from_addr   = format!(
        "\"{}\" <{}>",
        cfg.from_name.as_deref().unwrap_or("Academic Planning"),
        cfg.email_user,
    );
    let to_addr     = body.recipient_email.clone();
    let subject_str = body.email_subject.clone();
    let body_html   = body.email_body.replace('\n', "<br>");
    let email_user  = cfg.email_user.clone();

    tokio::spawn(async move {
        let result = send_via_smtp(&from_addr, &to_addr, &subject_str, &body_html, &email_user, &email_pass).await;

        match result {
            Ok(_) => {
                let _ = sqlx::query(
                    "UPDATE app.student_communication_logs
                     SET delivery_status = 'sent', sent_at = $1 WHERE id = $2"
                )
                .bind(Utc::now())
                .bind(log_id)
                .execute(&db_clone)
                .await;
                tracing::info!(log_id = %log_id, "Email sent successfully");
            }
            Err(e) => {
                let err_msg = e.to_string();
                let _ = sqlx::query(
                    "UPDATE app.student_communication_logs
                     SET delivery_status = 'failed', delivery_error = $1 WHERE id = $2"
                )
                .bind(crate::mail_security::friendly_mail_error(&err_msg))
                .bind(log_id)
                .execute(&db_clone)
                .await;
                tracing::error!(log_id = %log_id, error = %err_msg, "Email send failed");
            }
        }

        // Invalidate per-student history cache
        let history_key = format!("comm:history:{}", student_id);
        cache::invalidate(&redis_clone, &[history_key.as_str()]).await.ok();
    });

    // ── Return immediately — SMTP task is running concurrently ─────────────────
    Ok(HttpResponse::Ok().json(SendEmailResponse {
        success:         true,
        log_id,
        delivery_status: "pending".to_string(),
        error:           None,
    }))
}

// ─── Resolve email config (by ID → default → any active) ─────────────────────
async fn resolve_email_config(db: &PgPool, config_id: Option<Uuid>) -> AppResult<EmailAuth> {
    // 1. Specific config requested by the caller
    if let Some(id) = config_id {
        let row = sqlx::query_as::<_, EmailAuth>(
            "SELECT id, email_user, email_pass, from_name
             FROM app.email_configurations
             WHERE id = $1 AND is_active = true"
        )
        .bind(id)
        .fetch_optional(db)
        .await?;
        if let Some(cfg) = row { return Ok(cfg); }
        // Specific ID not found / inactive — fall through to defaults below
        tracing::warn!(%id, "Requested email_config_id not found or inactive — falling back to default");
    }

    // 2. Admin-designated default
    let default_row = sqlx::query_as::<_, EmailAuth>(
        "SELECT id, email_user, email_pass, from_name
         FROM app.email_configurations
         WHERE is_default = true AND is_active = true
         LIMIT 1"
    )
    .fetch_optional(db)
    .await?;
    if let Some(cfg) = default_row { return Ok(cfg); }

    // 3. Any active config (no default set yet — pick the oldest/first created)
    let any_row = sqlx::query_as::<_, EmailAuth>(
        "SELECT id, email_user, email_pass, from_name
         FROM app.email_configurations
         WHERE is_active = true
         ORDER BY created_at ASC
         LIMIT 1"
    )
    .fetch_optional(db)
    .await?;

    any_row.ok_or_else(|| AppError::BadRequest(
        "No active email configuration found. Please configure a sender account first.".into()
    ))
}

// ─── lettre async SMTP send ───────────────────────────────────────────────────
async fn send_via_smtp(
    from:      &str,
    to:        &str,
    subject:   &str,
    body_html: &str,
    smtp_user: &str,
    smtp_pass: &str,
) -> anyhow::Result<()> {
    let email = Message::builder()
        .from(from.parse()?)
        .to(to.parse()?)
        .subject(subject)
        .header(ContentType::TEXT_HTML)
        .body(body_html.to_string())?;

    let creds = Credentials::new(smtp_user.to_string(), smtp_pass.to_string());
    let mailer: AsyncSmtpTransport<Tokio1Executor> =
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay("smtp.gmail.com")?
            .port(587)
            .credentials(creds)
            .build();

    mailer.send(email).await?;
    Ok(())
}
