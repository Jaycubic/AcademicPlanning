// src/models/student.rs
// Student data structures for the photo portal.

use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};

/// Row from MySQL `studentdata` table — only the columns the portal needs.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct StudentRow {
    #[sqlx(rename = "Student Name")]
    pub student_name: Option<String>,
    #[sqlx(rename = "Email ID")]
    pub email_id: Option<String>,
    #[sqlx(rename = "Student Cvue No.")]
    pub student_cvue_no: Option<i32>,
    #[sqlx(rename = "DOB")]
    pub dob: Option<NaiveDateTime>,
    #[sqlx(rename = "BloodGroup")]
    pub blood_group: Option<String>,
    #[sqlx(rename = "Batch")]
    pub batch: Option<String>,
    #[sqlx(rename = "Photo")]
    pub photo: Option<String>,
}

/// Response sent back to the frontend after successful validation.
#[derive(Debug, Serialize)]
pub struct StudentInfoResponse {
    pub student_name: String,
    pub email: String,
    pub student_id: i32,
    pub dob: Option<String>,
    pub blood_group: Option<String>,
    pub batch: String,
    pub has_existing_photo: bool,
}

/// Request body for the validate endpoint.
#[derive(Debug, Deserialize)]
pub struct ValidateRequest {
    pub student_id: u32,
}

/// JWT claims for photo portal tokens.
#[derive(Debug, Serialize, Deserialize)]
pub struct PortalClaims {
    /// Subject — the student ID
    pub sub: u32,
    /// Issuer — always "photo-portal"
    pub iss: String,
    /// Client IP for binding
    pub ip: String,
    /// Expiration timestamp
    pub exp: usize,
    /// Issued at timestamp
    pub iat: usize,
}
