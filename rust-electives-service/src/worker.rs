use actix_web::web;
use chrono::{Duration, Utc};
use lettre::{
    message::Mailbox,
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use serde::Deserialize;
use sqlx::Row;
use tokio::time::{sleep, Duration as TokioDuration};
use uuid::Uuid;

use crate::{auth::decrypt_mail, errors::ApiError, state::AppState};

struct MailJob {
    id: Uuid,
    challenge_id: Uuid,
    recipient_ciphertext: Vec<u8>,
    payload_ciphertext: Vec<u8>,
    attempts: i16,
}

#[derive(Deserialize)]
struct VerificationPayload {
    code: String,
    #[serde(rename = "challengeId")]
    challenge_id: Uuid,
}

pub fn start_outbox_worker(state: web::Data<AppState>) {
    tokio::spawn(async move {
        loop {
            if let Err(error) = update_cycle_lifecycle(&state).await {
                tracing::error!(error = %error, "Elective cycle lifecycle update failed");
            }
            match process_batch(&state).await {
                Ok(0) => sleep(TokioDuration::from_secs(2)).await,
                Ok(_) => {}
                Err(error) => {
                    tracing::error!(error = %error, "Elective email outbox batch failed");
                    sleep(TokioDuration::from_secs(5)).await;
                }
            }
        }
    });
}

async fn update_cycle_lifecycle(state: &AppState) -> Result<(), ApiError> {
    // 1. Advance canonical plan_elective_selection_config windows (if table exists)
    let config_table_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'app' AND table_name = 'plan_elective_selection_config'
         )",
    )
    .fetch_one(&state.postgres)
    .await
    .unwrap_or(false);

    if config_table_exists {
        sqlx::query(
            "UPDATE app.plan_elective_selection_config
             SET status = CASE
                   WHEN status = 'PUBLISHED' AND opens_at <= now() AND closes_at > now() THEN 'OPEN'
                   WHEN status IN ('PUBLISHED', 'OPEN') AND closes_at <= now() THEN 'CLOSED'
                   ELSE status
                 END,
                 updated_at = now(), row_version = row_version + 1
             WHERE (status = 'PUBLISHED' AND opens_at <= now())
                OR (status = 'OPEN' AND closes_at <= now())",
        )
        .execute(&state.postgres)
        .await?;
    }

    // 2. Backward compatibility: advance legacy elective_portal_cycle if table exists
    let legacy_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'app' AND table_name = 'elective_portal_cycle'
         )",
    )
    .fetch_one(&state.postgres)
    .await
    .unwrap_or(false);

    if legacy_exists {
        let _ = sqlx::query(
            "UPDATE app.elective_portal_cycle
             SET status = CASE
                   WHEN status = 'PUBLISHED' AND opens_at <= now() AND closes_at > now() THEN 'OPEN'
                   WHEN status IN ('PUBLISHED', 'OPEN') AND closes_at <= now() THEN 'CLOSED'
                   ELSE status
                 END,
                 updated_at = now(), row_version = row_version + 1
             WHERE (status = 'PUBLISHED' AND opens_at <= now())
                OR (status = 'OPEN' AND closes_at <= now())",
        )
        .execute(&state.postgres)
        .await;
    }

    Ok(())
}

async fn process_batch(state: &AppState) -> Result<usize, ApiError> {
    let mut transaction = state.postgres.begin().await?;
    sqlx::query("DELETE FROM app.elective_portal_rate_limit WHERE expires_at <= now()")
        .execute(&mut *transaction)
        .await?;
    let rows = sqlx::query(
        "WITH candidates AS (
           SELECT id
           FROM app.elective_portal_email_outbox
           WHERE (status IN ('PENDING', 'RETRY') AND available_at <= now())
              OR (status = 'SENDING' AND lease_expires_at <= now())
           ORDER BY available_at, created_at
           FOR UPDATE SKIP LOCKED
           LIMIT $1
         )
         UPDATE app.elective_portal_email_outbox AS outbox
         SET status = 'SENDING', claimed_at = now(),
             lease_expires_at = now() + interval '2 minutes',
             attempts = attempts + 1
         FROM candidates
         WHERE outbox.id = candidates.id
         RETURNING outbox.id, outbox.deduplication_key,
                   outbox.recipient_ciphertext, outbox.payload_ciphertext, outbox.attempts",
    )
    .bind(state.config.mail_batch_size)
    .fetch_all(&mut *transaction)
    .await?;
    transaction.commit().await?;

    let mut processed = 0;
    for row in rows {
        let job = MailJob {
            id: row.try_get("id").map_err(|_| ApiError::Internal)?,
            challenge_id: row
                .try_get::<String, _>("deduplication_key")
                .map_err(|_| ApiError::Internal)?
                .parse()
                .map_err(|_| ApiError::Internal)?,
            recipient_ciphertext: row
                .try_get("recipient_ciphertext")
                .map_err(|_| ApiError::Internal)?,
            payload_ciphertext: row
                .try_get("payload_ciphertext")
                .map_err(|_| ApiError::Internal)?,
            attempts: row.try_get("attempts").map_err(|_| ApiError::Internal)?,
        };
        send_job(state, job).await?;
        processed += 1;
    }
    Ok(processed)
}

async fn send_job(state: &AppState, job: MailJob) -> Result<(), ApiError> {
    let active: bool = sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM app.elective_portal_auth_challenge
           WHERE id = $1 AND state = 'PENDING' AND expires_at > now()
         )",
    )
    .bind(job.challenge_id)
    .fetch_one(&state.postgres)
    .await?;
    if !active {
        sqlx::query(
            "UPDATE app.elective_portal_email_outbox
             SET status = 'DEAD', recipient_ciphertext = ''::bytea,
                 payload_ciphertext = ''::bytea, last_error_code = 'CHALLENGE_EXPIRED',
                 claimed_at = NULL, lease_expires_at = NULL
             WHERE id = $1",
        )
        .bind(job.id)
        .execute(&state.postgres)
        .await?;
        return Ok(());
    }

    let recipient_bytes = decrypt_mail(state, &job.recipient_ciphertext)?;
    let payload_bytes = decrypt_mail(state, &job.payload_ciphertext)?;
    let recipient = String::from_utf8(recipient_bytes).map_err(|_| ApiError::Internal)?;
    let payload: VerificationPayload =
        serde_json::from_slice(&payload_bytes).map_err(|_| ApiError::Internal)?;
    if payload.challenge_id != job.challenge_id {
        return Err(ApiError::Internal);
    }

    let from_str = if state.config.smtp_from.contains('@') {
        state.config.smtp_from.clone()
    } else {
        format!("{} <{}>", state.config.smtp_from.trim(), state.config.smtp_user.trim())
    };
    let from: Mailbox = from_str.parse().map_err(|error| {
        tracing::error!(error = %error, "Invalid from mailbox '{}'", from_str);
        ApiError::Internal
    })?;
    let to: Mailbox = recipient.parse().map_err(|_| ApiError::Internal)?;
    let message = Message::builder()
        .from(from)
        .to(to)
        .subject("Course Electives verification code")
        .body(format!(
            "Your Course Electives verification code is {}. It expires in 5 minutes. If you did not request it, ignore this email.",
            payload.code
        ))
        .map_err(|_| ApiError::Internal)?;
    let smtp_pass = if state.config.smtp_host.contains("gmail.com") {
        state.config.smtp_password.replace(' ', "")
    } else {
        state.config.smtp_password.clone()
    };
    let credentials = Credentials::new(
        state.config.smtp_user.clone(),
        smtp_pass,
    );
    let delivery_result =
        match AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&state.config.smtp_host) {
            Ok(builder) => {
                builder
                    .port(state.config.smtp_port)
                    .credentials(credentials)
                    .build()
                    .send(message)
                    .await
            }
            Err(error) => Err(error),
        };

    match delivery_result {
        Ok(_) => {
            let mut transaction = state.postgres.begin().await?;
            sqlx::query(
                "UPDATE app.elective_portal_email_outbox
                 SET status = 'SENT', sent_at = now(),
                     recipient_ciphertext = ''::bytea, payload_ciphertext = ''::bytea,
                     last_error_code = NULL, claimed_at = NULL, lease_expires_at = NULL
                 WHERE id = $1 AND status = 'SENDING'",
            )
            .bind(job.id)
            .execute(&mut *transaction)
            .await?;
            sqlx::query(
                "UPDATE app.elective_portal_auth_challenge
                 SET sent_at = now()
                 WHERE id = $1",
            )
            .bind(job.challenge_id)
            .execute(&mut *transaction)
            .await?;
            log_mail_event(
                state,
                &mut transaction,
                job.challenge_id,
                "EMAIL_ACCEPTED",
                serde_json::json!({"attempt": job.attempts}),
            )
            .await?;
            transaction.commit().await?;
            tracing::info!(
                outbox_id = %job.id,
                challenge_id = %job.challenge_id,
                attempt = job.attempts,
                "Verification email accepted by SMTP server"
            );
            Ok(())
        }
        Err(error) => {
            let backoff_seconds = 5i64.saturating_mul(2i64.saturating_pow(
                u32::try_from(job.attempts.min(8)).unwrap_or(8),
            ));
            let exhausted = job.attempts >= state.config.mail_max_attempts;
            tracing::error!(
                outbox_id = %job.id,
                challenge_id = %job.challenge_id,
                attempt = job.attempts,
                error = %error,
                retrying = !exhausted,
                "SMTP delivery of verification email failed"
            );
            let mut transaction = state.postgres.begin().await?;
            sqlx::query(
                "UPDATE app.elective_portal_email_outbox
                 SET status = CASE WHEN $2 THEN 'DEAD' ELSE 'RETRY' END,
                     available_at = $3,
                     recipient_ciphertext = CASE WHEN $2 THEN ''::bytea ELSE recipient_ciphertext END,
                     payload_ciphertext = CASE WHEN $2 THEN ''::bytea ELSE payload_ciphertext END,
                     last_error_code = 'SMTP_DELIVERY_FAILED',
                     claimed_at = NULL, lease_expires_at = NULL
                 WHERE id = $1 AND status = 'SENDING'",
            )
            .bind(job.id)
            .bind(exhausted)
            .bind(Utc::now() + Duration::seconds(backoff_seconds))
            .execute(&mut *transaction)
            .await?;
            log_mail_event(
                state,
                &mut transaction,
                job.challenge_id,
                "EMAIL_DELIVERY_FAILED",
                serde_json::json!({
                    "attempt": job.attempts,
                    "retrying": !exhausted
                }),
            )
            .await?;
            transaction.commit().await?;
            Ok(())
        }
    }
}

async fn log_mail_event(
    state: &AppState,
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    challenge_id: Uuid,
    event_type: &str,
    details: serde_json::Value,
) -> Result<(), ApiError> {
    let student_id: Option<String> = sqlx::query_scalar(
        "SELECT student_id FROM app.elective_portal_auth_challenge WHERE id = $1",
    )
    .bind(challenge_id)
    .fetch_optional(&mut **transaction)
    .await?;
    crate::auth::log_auth_event(
        transaction,
        student_id.as_deref(),
        event_type,
        Some(challenge_id),
        None,
        None,
        details,
    )
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "Failed to write email delivery audit event");
        ApiError::Unavailable
    })
}
