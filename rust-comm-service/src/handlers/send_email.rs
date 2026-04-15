// src/handlers/send_email.rs
// Core concurrent email send handler.
//
// Flow:
//  1. Validate request fields
//  2. Resolve email config (by ID or pick the default)
//  3. INSERT a 'pending' log record to get a log_id immediately
//  4. Spawn the actual SMTP send on a tokio task (non-blocking)
//  5. When the task completes, UPDATE the log to 'sent' or 'failed'
//  6. Return immediately after spawn so multiple senders don't block each other

use actix_web::{web, HttpResponse};
use chrono::Utc;
use lettre::{
    message::header::ContentType, transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    cache,
    handlers::AppState,
    models::{AppError, AppResult, SendEmailRequest, SendEmailResponse},
};

pub async fn send(
    state: web::Data<AppState>,
    body:  web::Json<SendEmailRequest>,
) -> AppResult<HttpResponse> {
    // ── 1. Validate ───────────────────────────────────────────────────────────
    if body.recipient_email.is_empty() || body.email_subject.is_empty() || body.email_body.is_empty() {
        return Err(AppError::BadRequest(
            "recipient_email, email_subject, and email_body are required".into(),
        ));
    }

    // ── 2. Resolve email config ───────────────────────────────────────────────
    let cfg = resolve_email_config(&state.db, body.email_config_id).await?;

    // ── 3. INSERT pending log ─────────────────────────────────────────────────
    let log_id = Uuid::new_v4();
    sqlx::query!(
        r#"INSERT INTO app.student_communication_logs
             (id, student_id, student_name, batch, snapshot_id,
              message_type_code, message_type_label, email_subject, email_body,
              shortfall_included, shortfall_text, sender, email_config_id,
              sender_email, recipient_email, delivery_status, sent_at, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending',NULL,NOW())"#,
        log_id,
        body.student_id,
        body.student_name,
        body.batch,
        body.snapshot_id,
        body.message_type_code,
        body.message_type_label.as_deref(),
        body.email_subject,
        body.email_body,
        body.shortfall_included,
        body.shortfall_text.as_deref(),
        body.sender.as_deref().unwrap_or("system"),
        cfg.config_id,
        cfg.email_user,
        body.recipient_email,
    )
    .execute(&state.db)
    .await?;

    // ── 4. Spawn send task — non-blocking ─────────────────────────────────────
    let db_clone      = state.db.clone();
    let redis_clone   = state.redis.clone();
    let student_id    = body.student_id.clone();
    let from_addr     = format!(
        "\"{}\" <{}>",
        cfg.from_name.as_deref().unwrap_or("Academic Planning"),
        cfg.email_user,
    );
    let to_addr       = body.recipient_email.clone();
    let subject_str   = body.email_subject.clone();
    // Convert plain newlines to <br> for basic HTML
    let body_html     = body.email_body.replace('\n', "<br>");
    let body_plain    = body.email_body.clone();
    let email_user    = cfg.email_user.clone();
    let email_pass    = cfg.email_pass.clone();

    tokio::spawn(async move {
        let result = send_via_smtp(
            &from_addr, &to_addr, &subject_str, &body_html, &body_plain,
            &email_user, &email_pass,
        )
        .await;

        match result {
            Ok(_) => {
                let _ = sqlx::query!(
                    "UPDATE app.student_communication_logs
                     SET delivery_status = 'sent', sent_at = $1
                     WHERE id = $2",
                    Utc::now().naive_utc(),
                    log_id,
                )
                .execute(&db_clone)
                .await;
                tracing::info!(log_id = %log_id, "Email sent successfully");
            }
            Err(e) => {
                let err_msg = e.to_string();
                let _ = sqlx::query!(
                    "UPDATE app.student_communication_logs
                     SET delivery_status = 'failed', delivery_error = $1
                     WHERE id = $2",
                    err_msg,
                    log_id,
                )
                .execute(&db_clone)
                .await;
                tracing::error!(log_id = %log_id, error = %err_msg, "Email send failed");
            }
        }

        // Invalidate per-student history cache so next read is fresh
        let history_key = format!("comm:history:{}", student_id);
        cache::invalidate(&redis_clone, &[history_key.as_str()]).await.ok();
    });

    // ── 5. Return immediately (task is running concurrently) ──────────────────
    Ok(HttpResponse::Ok().json(SendEmailResponse {
        success:         true,
        log_id,
        delivery_status: "pending".to_string(),
        error:           None,
    }))
}

// ─── Resolve email config (by ID or default) ─────────────────────────────────
struct ResolvedConfig {
    config_id:  Option<Uuid>,
    email_user: String,
    email_pass: String,
    from_name:  Option<String>,
}

async fn resolve_email_config(
    db:        &PgPool,
    config_id: Option<Uuid>,
) -> AppResult<ResolvedConfig> {
    if let Some(id) = config_id {
        let row = sqlx::query!(
            "SELECT id, email_user, email_pass, from_name FROM app.email_configurations
             WHERE id = $1 AND is_active = true",
            id
        )
        .fetch_optional(db)
        .await?
        .ok_or_else(|| AppError::NotFound("Email config not found".into()))?;
        Ok(ResolvedConfig {
            config_id: Some(row.id),
            email_user: row.email_user,
            email_pass: row.email_pass,
            from_name:  row.from_name,
        })
    } else {
        let row = sqlx::query!(
            "SELECT id, email_user, email_pass, from_name FROM app.email_configurations
             WHERE is_default = true AND is_active = true LIMIT 1"
        )
        .fetch_optional(db)
        .await?
        .ok_or_else(|| AppError::BadRequest(
            "No active email configuration found. Please configure a sender account first.".into(),
        ))?;
        Ok(ResolvedConfig {
            config_id: Some(row.id),
            email_user: row.email_user,
            email_pass: row.email_pass,
            from_name:  row.from_name,
        })
    }
}

// ─── lettre SMTP send (async) ─────────────────────────────────────────────────
async fn send_via_smtp(
    from:       &str,
    to:         &str,
    subject:    &str,
    body_html:  &str,
    body_plain: &str,
    smtp_user:  &str,
    smtp_pass:  &str,
) -> anyhow::Result<()> {
    let email = Message::builder()
        .from(from.parse()?)
        .to(to.parse()?)
        .subject(subject)
        .header(ContentType::TEXT_HTML)
        .body(body_html.to_string())?;

    let creds = Credentials::new(smtp_user.to_string(), smtp_pass.to_string());

    let mailer = AsyncSmtpTransport::<Tokio1Executor>::starttls_relay("smtp.gmail.com")?
        .port(587)
        .credentials(creds)
        .build();

    mailer.send(email).await?;
    Ok(())
}
