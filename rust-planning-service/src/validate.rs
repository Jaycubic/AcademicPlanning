// rust-planning-service/src/validate.rs
// Cycle validation queries implementing V001..V012 catalogue from Phase 3 spec §5.

use sqlx::PgPool;
use std::collections::HashSet;

use crate::dto::{Finding, ValidateReq, ValidateResp, ValidationCounts};
use crate::errors::AppError;

const MAX_FINDINGS: usize = 5000;

#[derive(Debug, sqlx::FromRow)]
struct V001Row {
    offering_id: i32,
    course_code: String,
    batch: String,
    demand_count: i32,
}

#[derive(Debug, sqlx::FromRow)]
struct V002Row {
    offering_id: i32,
    course_code: String,
    batch: String,
    demand_count: i32,
    total_cap: i32,
}

#[derive(Debug, sqlx::FromRow)]
struct V003Row {
    section_pk: i32,
    offering_id: i32,
    course_code: String,
    seq: i32,
}

#[derive(Debug, sqlx::FromRow)]
struct V004Row {
    offering_id: i32,
    section_id: String,
    cnt: i64,
}

#[derive(Debug, sqlx::FromRow)]
struct V005Row {
    section_pk: i32,
    offering_id: i32,
    section_id: Option<String>,
    course_code: String,
    offering_credits: f64,
    p_credits: f64,
    s_credits: f64,
}

#[derive(Debug, sqlx::FromRow)]
#[allow(dead_code)]
struct V006Row {
    section_pk: i32,
    offering_id: i32,
    section_id: Option<String>,
    course_code: String,
    primary_id: Option<i32>,
    is_tbd: Option<bool>,
}

#[derive(Debug, sqlx::FromRow)]
struct V007Row {
    section_pk: i32,
    offering_id: i32,
    section_id: Option<String>,
    course_code: String,
}

#[derive(Debug, sqlx::FromRow)]
struct V008Row {
    section_pk: i32,
    offering_id: i32,
    section_id: Option<String>,
    role: String,
    faculty_name_raw: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct V010Row {
    section_pk: i32,
    offering_id: i32,
    section_id: Option<String>,
    capacity: Option<i32>,
}

#[derive(Debug, sqlx::FromRow)]
struct V011Row {
    offering_id: i32,
    course_code: String,
    batch: String,
    department: Option<String>,
    school: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct V012Row {
    offering_id: i32,
    course_code: String,
    batch: String,
}

pub async fn validate_cycle(pool: &PgPool, req: ValidateReq) -> Result<ValidateResp, AppError> {
    // 1. Fetch Cycle config to check allow_tbd_on_submit
    let cycle_config_opt: Option<(serde_json::Value,)> = sqlx::query_as(
        "SELECT config FROM app.plan_cycle WHERE id = $1"
    )
    .bind(req.cycle_id)
    .fetch_optional(pool)
    .await?;

    let cycle_config = match cycle_config_opt {
        Some((cfg,)) => cfg,
        None => return Err(AppError::NotFound(format!("Plan cycle {} not found", req.cycle_id))),
    };

    let allow_tbd = cycle_config
        .get("allow_tbd_on_submit")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let v006_severity = if allow_tbd { "WARN" } else { "ERROR" };

    let rule_filter: Option<HashSet<String>> = req.rules.map(|r| r.into_iter().collect());
    let should_run = |code: &str| -> bool {
        match &rule_filter {
            Some(set) => set.contains(code),
            None => true,
        }
    };

    let mut findings: Vec<Finding> = Vec::new();
    let mut truncated = false;

    macro_rules! push_finding {
        ($finding:expr) => {
            if findings.len() < MAX_FINDINGS {
                findings.push($finding);
            } else {
                truncated = true;
            }
        };
    }

    // ── V001: Offerings with demand > 0 and no active section ─────────────────
    if should_run("V001") && !truncated {
        let rows = sqlx::query_as::<_, V001Row>(
            r#"
            SELECT o.id as offering_id, o.course_code, o.batch, o.demand_count
            FROM app.plan_offering o
            WHERE o.cycle_id = $1 AND o.status = 'ACTIVE' AND o.demand_count > 0
              AND ($2::int IS NULL OR o.department_id = $2)
              AND NOT EXISTS (
                SELECT 1 FROM app.plan_section s
                WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
              )
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            push_finding!(Finding {
                rule: "V001".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: None,
                message: format!(
                    "Offering {} ({}) has demand {} but no active sections",
                    r.course_code, r.batch, r.demand_count
                ),
                hint: "Run sectioning engine or add manual section".to_string(),
            });
        }
    }

    // ── V002: SUM(section.capacity) < demand_count ────────────────────────────
    if should_run("V002") && !truncated {
        let rows = sqlx::query_as::<_, V002Row>(
            r#"
            SELECT o.id as offering_id, o.course_code, o.batch, o.demand_count,
                   COALESCE(SUM(s.capacity), 0)::int as total_cap
            FROM app.plan_offering o
            LEFT JOIN app.plan_section s ON s.offering_id = o.id AND s.status = 'ACTIVE'
            WHERE o.cycle_id = $1 AND o.status = 'ACTIVE' AND o.demand_count > 0
              AND ($2::int IS NULL OR o.department_id = $2)
            GROUP BY o.id, o.course_code, o.batch, o.demand_count
            HAVING o.demand_count > COALESCE(SUM(s.capacity), 0)
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            push_finding!(Finding {
                rule: "V002".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: None,
                message: format!(
                    "Offering {} ({}) total capacity {} is less than demand {}",
                    r.course_code, r.batch, r.total_cap, r.demand_count
                ),
                hint: "Increase section capacities or add more sections".to_string(),
            });
        }
    }

    // ── V003: Active section has NULL section_id ──────────────────────────────
    if should_run("V003") && !truncated {
        let rows = sqlx::query_as::<_, V003Row>(
            r#"
            SELECT s.id as section_pk, s.offering_id, s.course_code, s.seq
            FROM app.plan_section s
            JOIN app.plan_offering o ON s.offering_id = o.id
            WHERE s.cycle_id = $1 AND s.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND s.section_id IS NULL
              AND ($2::int IS NULL OR o.department_id = $2)
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            push_finding!(Finding {
                rule: "V003".to_string(),
                severity: "WARN".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: Some(r.section_pk),
                message: format!(
                    "Section seq {} for {} has no section ID",
                    r.seq, r.course_code
                ),
                hint: "Check section ID rules or configure batch/semester rule".to_string(),
            });
        }
    }

    // ── V004: Duplicate section_id within one offering ────────────────────────
    if should_run("V004") && !truncated {
        let rows = sqlx::query_as::<_, V004Row>(
            r#"
            SELECT s.offering_id, s.section_id, COUNT(*) as cnt
            FROM app.plan_section s
            JOIN app.plan_offering o ON s.offering_id = o.id
            WHERE s.cycle_id = $1 AND s.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND s.section_id IS NOT NULL
              AND ($2::int IS NULL OR o.department_id = $2)
            GROUP BY s.offering_id, s.section_id
            HAVING COUNT(*) > 1
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            push_finding!(Finding {
                rule: "V004".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: None,
                message: format!(
                    "Duplicate section ID '{}' within offering (count: {})",
                    r.section_id, r.cnt
                ),
                hint: "Re-letter sections or rename manual section".to_string(),
            });
        }
    }

    // ── V005: PF credits + SF credits <> course credits ───────────────────────
    if should_run("V005") && !truncated {
        let rows = sqlx::query_as::<_, V005Row>(
            r#"
            SELECT sec.id as section_pk, sec.offering_id, sec.section_id, o.course_code,
                   o.credits::float8 as offering_credits,
                   COALESCE(p.credits::float8, 0.0) as p_credits,
                   COALESCE(s.credits::float8, 0.0) as s_credits
            FROM app.plan_section sec
            JOIN app.plan_offering o ON sec.offering_id = o.id
            JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
            LEFT JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
            WHERE sec.cycle_id = $1 AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND ABS((COALESCE(p.credits::float8, 0.0) + COALESCE(s.credits::float8, 0.0)) - o.credits::float8) > 0.01
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            let sec_label = r.section_id.unwrap_or_else(|| format!("PK:{}", r.section_pk));
            let total_fac_credits = r.p_credits + r.s_credits;
            push_finding!(Finding {
                rule: "V005".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: Some(r.section_pk),
                message: format!(
                    "Section {} ({}) faculty credits ({:.1} PF + {:.1} SF = {:.1}) != course credits ({:.1})",
                    sec_label, r.course_code, r.p_credits, r.s_credits, total_fac_credits, r.offering_credits
                ),
                hint: format!(
                    "Adjust split: PF {:.1} + SF {:.1} ≠ {:.1}",
                    r.p_credits, r.s_credits, r.offering_credits
                ),
            });
        }
    }

    // ── V006: Missing or TBD Primary Faculty ──────────────────────────────────
    if should_run("V006") && !truncated {
        let rows = sqlx::query_as::<_, V006Row>(
            r#"
            SELECT sec.id as section_pk, sec.offering_id, sec.section_id, o.course_code,
                   p.id as primary_id, p.is_tbd
            FROM app.plan_section sec
            JOIN app.plan_offering o ON sec.offering_id = o.id
            LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
            WHERE sec.cycle_id = $1 AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND (p.id IS NULL OR p.is_tbd = true)
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            let sec_label = r.section_id.unwrap_or_else(|| format!("PK:{}", r.section_pk));
            let status_desc = if r.primary_id.is_none() { "no" } else { "TBD" };
            push_finding!(Finding {
                rule: "V006".to_string(),
                severity: v006_severity.to_string(),
                offering_id: Some(r.offering_id),
                section_pk: Some(r.section_pk),
                message: format!(
                    "Section {} ({}) has {} Primary Faculty assigned",
                    sec_label, r.course_code, status_desc
                ),
                hint: "Assign a Primary Faculty member".to_string(),
            });
        }
    }

    // ── V007: Secondary Faculty set but Primary is missing or TBD ─────────────
    if should_run("V007") && !truncated {
        let rows = sqlx::query_as::<_, V007Row>(
            r#"
            SELECT sec.id as section_pk, sec.offering_id, sec.section_id, o.course_code
            FROM app.plan_section sec
            JOIN app.plan_offering o ON sec.offering_id = o.id
            JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
            LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
            WHERE sec.cycle_id = $1 AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND (p.id IS NULL OR p.is_tbd = true)
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            let sec_label = r.section_id.unwrap_or_else(|| format!("PK:{}", r.section_pk));
            push_finding!(Finding {
                rule: "V007".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: Some(r.section_pk),
                message: format!(
                    "Section {} ({}) has Secondary Faculty but no confirmed Primary Faculty",
                    sec_label, r.course_code
                ),
                hint: "Primary Faculty must be assigned before Secondary Faculty".to_string(),
            });
        }
    }

    // ── V008: Named faculty without employment type ───────────────────────────
    if should_run("V008") && !truncated {
        let rows = sqlx::query_as::<_, V008Row>(
            r#"
            SELECT f.section_pk, sec.offering_id, sec.section_id, f.role, f.faculty_name_raw
            FROM app.plan_section_faculty f
            JOIN app.plan_section sec ON f.section_pk = sec.id
            JOIN app.plan_offering o ON sec.offering_id = o.id
            WHERE sec.cycle_id = $1 AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND f.is_tbd = false
              AND (f.faculty_id IS NOT NULL OR (f.faculty_name_raw IS NOT NULL AND TRIM(f.faculty_name_raw) <> ''))
              AND (f.employment_type IS NULL OR TRIM(f.employment_type) = '')
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            let sec_label = r.section_id.unwrap_or_else(|| format!("PK:{}", r.section_pk));
            let name = r.faculty_name_raw.unwrap_or_else(|| "Named faculty".to_string());
            push_finding!(Finding {
                rule: "V008".to_string(),
                severity: "WARN".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: Some(r.section_pk),
                message: format!(
                    "Section {} has {} '{}' with no employment type specified",
                    sec_label, r.role, name
                ),
                hint: "Select employment type (Regular, Visiting, Adjunct, etc.)".to_string(),
            });
        }
    }

    // ── V010: Capacity out of allowed range (1-1000) ──────────────────────────
    if should_run("V010") && !truncated {
        let rows = sqlx::query_as::<_, V010Row>(
            r#"
            SELECT sec.id as section_pk, sec.offering_id, sec.section_id, sec.capacity
            FROM app.plan_section sec
            JOIN app.plan_offering o ON sec.offering_id = o.id
            WHERE sec.cycle_id = $1 AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND (sec.capacity IS NULL OR sec.capacity < 1 OR sec.capacity > 1000)
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            let sec_label = r.section_id.unwrap_or_else(|| format!("PK:{}", r.section_pk));
            push_finding!(Finding {
                rule: "V010".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: Some(r.section_pk),
                message: format!(
                    "Section {} capacity ({:?}) is out of allowed range (1-1000)",
                    sec_label, r.capacity
                ),
                hint: "Set capacity between 1 and 1000".to_string(),
            });
        }
    }

    // ── V011: Owner unresolved (department_id or school_id is NULL) ───────────
    if should_run("V011") && !truncated {
        let rows = sqlx::query_as::<_, V011Row>(
            r#"
            SELECT o.id as offering_id, o.course_code, o.batch, o.department, o.school
            FROM app.plan_offering o
            WHERE o.cycle_id = $1 AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND (o.department_id IS NULL OR o.school_id IS NULL)
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            push_finding!(Finding {
                rule: "V011".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: None,
                message: format!(
                    "Offering {} ({}) owner unresolved: department='{}', school='{}'",
                    r.course_code,
                    r.batch,
                    r.department.as_deref().unwrap_or("-"),
                    r.school.as_deref().unwrap_or("-")
                ),
                hint: "Set owner in Course Owners or map department/school masters".to_string(),
            });
        }
    }

    // ── V012: Credits non-numeric flag ────────────────────────────────────────
    if should_run("V012") && !truncated {
        let rows = sqlx::query_as::<_, V012Row>(
            r#"
            SELECT o.id as offering_id, o.course_code, o.batch
            FROM app.plan_offering o
            WHERE o.cycle_id = $1 AND o.status = 'ACTIVE'
              AND ($2::int IS NULL OR o.department_id = $2)
              AND (o.flags->>'credits_nonnumeric' = 'true')
            "#
        )
        .bind(req.cycle_id)
        .bind(req.department_id)
        .fetch_all(pool)
        .await?;

        for r in rows {
            push_finding!(Finding {
                rule: "V012".to_string(),
                severity: "ERROR".to_string(),
                offering_id: Some(r.offering_id),
                section_pk: None,
                message: format!(
                    "Offering {} ({}) has non-numeric credits flag set",
                    r.course_code, r.batch
                ),
                hint: "Fix credits value on course offering".to_string(),
            });
        }
    }

    let mut error_count = 0;
    let mut warn_count = 0;
    for f in &findings {
        if f.severity == "ERROR" {
            error_count += 1;
        } else {
            warn_count += 1;
        }
    }

    Ok(ValidateResp {
        counts: ValidationCounts {
            error: error_count,
            warn: warn_count,
        },
        findings,
        truncated,
    })
}
