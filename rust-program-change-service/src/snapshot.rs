use crate::domain::*;
use crate::errors::ApiError;
use crate::normalize;
use std::collections::{BTreeMap, HashSet};

pub fn is_core(attribute: &Option<String>, short_name: &Option<String>) -> bool {
    let attr = attribute.as_deref().unwrap_or("").trim().to_uppercase();
    let short = short_name.as_deref().unwrap_or("").trim();
    matches!(attr.as_str(), "CORE" | "CAPSTONE" | "FOUNDATION CORE")
        || short == "MjCo"
        || short == "MnCo"
}

pub fn build_program_plan(
    name: &str,
    kind: &str, // "MAJOR" or "MINOR"
    rows: &[AnnexureRow],
    completed: &HashSet<String>, // upper-cased course codes
    enrolled: &HashSet<String>,
    current_year: Option<i32>,
) -> ProgramPlan {
    // 1. Group rows by (year_no, course_code); when duplicates exist keep larger credits
    let mut deduped: BTreeMap<(Option<i32>, String), AnnexureRow> = BTreeMap::new();
    for row in rows {
        let code = row.course_code.trim().to_uppercase();
        let key = (row.year_no, code);
        match deduped.get(&key) {
            Some(existing) if existing.credits >= row.credits => {}
            _ => {
                deduped.insert(key, row.clone());
            }
        }
    }

    // 2 & 3. Put each course into bucket for its year_no
    let mut year_buckets: BTreeMap<Option<i32>, (Vec<PlanCourse>, Vec<PlanCourse>)> =
        BTreeMap::new();

    for ((year_no, _), row) in deduped {
        let upper_code = row.course_code.trim().to_uppercase();
        let status = if completed.contains(&upper_code) {
            "COMPLETED".to_string()
        } else if enrolled.contains(&upper_code) {
            "ENROLLED".to_string()
        } else {
            "PENDING".to_string()
        };

        let course = PlanCourse {
            course_code: upper_code,
            course_title: row.course_title,
            credits: row.credits,
            semester: row.semester,
            attribute: row.attribute.clone(),
            short_name: row.short_name.clone(),
            status,
        };

        let entry = year_buckets.entry(year_no).or_default();
        if is_core(&row.attribute, &row.short_name) {
            entry.0.push(course);
        } else {
            entry.1.push(course);
        }
    }

    // Sort courses inside each year by course_code
    for (core, electives) in year_buckets.values_mut() {
        core.sort_by(|a, b| a.course_code.cmp(&b.course_code));
        electives.sort_by(|a, b| a.course_code.cmp(&b.course_code));
    }

    // 4 & 5. Build PlanYear vec: None sorts first in BTreeMap, but move None to the end of Vec!
    let mut years = Vec::new();
    let mut none_year: Option<PlanYear> = None;

    let mut total_core_credits = 0.0;
    let mut total_elective_credits = 0.0;
    let mut core_credits_completed = 0.0;
    let mut core_credits_enrolled = 0.0;

    for (year_no, (core, electives)) in year_buckets {
        let year_core_credits: f64 = core.iter().map(|c| c.credits).sum();
        let year_elective_credits: f64 = electives.iter().map(|c| c.credits).sum();

        total_core_credits += year_core_credits;
        total_elective_credits += year_elective_credits;

        for c in &core {
            if c.status == "COMPLETED" {
                core_credits_completed += c.credits;
            } else if c.status == "ENROLLED" {
                core_credits_enrolled += c.credits;
            }
        }

        let is_catch_up = match (year_no, current_year) {
            (Some(y), Some(cy)) => y < cy,
            _ => false,
        };
        let is_current = match (year_no, current_year) {
            (Some(y), Some(cy)) => y == cy,
            _ => false,
        };
        let label = match year_no {
            Some(y) => format!("Year {}", y),
            None => "Year not specified".to_string(),
        };

        let plan_year = PlanYear {
            year: year_no,
            label,
            is_catch_up,
            is_current,
            core,
            electives,
            core_credits: year_core_credits,
            elective_credits: year_elective_credits,
        };

        if year_no.is_none() {
            none_year = Some(plan_year);
        } else {
            years.push(plan_year);
        }
    }

    // Move None year to the end
    if let Some(ny) = none_year {
        years.push(ny);
    }

    let core_credits_remaining =
        (total_core_credits - core_credits_completed - core_credits_enrolled).max(0.0);

    let totals = PlanTotals {
        core_credits: total_core_credits,
        elective_credits: total_elective_credits,
        core_credits_completed,
        core_credits_enrolled,
        core_credits_remaining,
    };

    ProgramPlan {
        name: name.to_string(),
        kind: kind.to_string(),
        totals,
        years,
    }
}

#[derive(sqlx::FromRow)]
struct ProfileDbRow {
    student_id: String,
    student_name: Option<String>,
    email: Option<String>,
    major: Option<String>,
    secondary_major: Option<String>,
    minor: Option<String>,
    cgpa: Option<f64>,
    batch: Option<String>,
}

pub async fn load_profile(
    pool: &sqlx::PgPool,
    student_id: &str,
) -> Result<Option<(StudentProfile, String)>, ApiError> {
    let row = sqlx::query_as::<_, ProfileDbRow>(
        r#"SELECT student_id, student_name, email, major, secondary_major, minor, cgpa::float8 AS cgpa, batch
           FROM app.studentsmajorminor
           WHERE student_id = $1
           ORDER BY created_at DESC NULLS LAST, id DESC
           LIMIT 1"#,
    )
    .bind(student_id)
    .fetch_optional(pool)
    .await?;

    let row = match row {
        Some(r) => r,
        None => return Ok(None),
    };

    let raw_batch = match row.batch {
        Some(ref b) if !b.trim().is_empty() => b.trim().to_string(),
        _ => return Err(ApiError::NotFound("Student record not found")),
    };
    let b_key = normalize::batch_key(&raw_batch);
    let profile = StudentProfile {
        student_id: row.student_id,
        name: row.student_name,
        email: row.email,
        batch: b_key.clone(),
        current_year: None,
        cgpa: row.cgpa,
        major: row.major,
        secondary_major: row.secondary_major,
        minor: row.minor,
    };
    Ok(Some((profile, b_key)))
}

pub async fn load_current_year(
    pool: &sqlx::PgPool,
    batch_key: &str,
    academic_year: &str,
) -> Result<Option<i32>, ApiError> {
    let sql = format!(
        r#"SELECT valid_academic_years
           FROM app.batch_academic_years
           WHERE {} = $1
           LIMIT 1"#,
        normalize::batch_sql("batch")
    );
    let row: Option<serde_json::Value> = sqlx::query_scalar(&sql)
        .bind(batch_key)
        .fetch_optional(pool)
        .await?;

    let val = match row {
        Some(v) => v,
        None => return Ok(None),
    };

    let target = academic_year.trim();
    if let Some(arr) = val.as_array() {
        for (idx, item) in arr.iter().enumerate() {
            if let Some(s) = item.as_str() {
                if s.trim() == target {
                    let year_no = (idx + 1) as i32;
                    if (1..=4).contains(&year_no) {
                        return Ok(Some(year_no));
                    }
                }
            }
        }
    }
    Ok(None)
}

#[derive(sqlx::FromRow)]
struct AuditDbRow {
    course_code: String,
    course_title: Option<String>,
    enrollment_status: Option<String>,
    term_name: Option<String>,
    credits_attempted: Option<f64>,
    credits_earned: Option<f64>,
    grade: Option<String>,
    requirement: Option<String>,
    total_required: Option<f64>,
}

/// Group label for courses that are in neither the audit's requirement column nor the batch's annexure.
const NOT_IN_ANNEXURE: &str = "Not in Annexure";

/// One annexure row that lists a course for the student's batch (a course can sit in several categories).
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct AnnexureCandidate {
    pub short_name: String,
    pub area: Option<String>,
    pub category: Option<String>,
}

/// Annexure short name for a course whose audit row carries no requirement short name.
/// Preference: a row in the student's own major/minor area, else a University/Foundation row (not someone
/// else's Major/Minor programme), else any row; Core before Elective, then alphabetical, so it is deterministic.
pub fn pick_short_name(cands: &[AnnexureCandidate], student_areas: &[String]) -> Option<String> {
    let usable: Vec<&AnnexureCandidate> = cands.iter().filter(|c| !c.short_name.trim().is_empty()).collect();
    if usable.is_empty() {
        return None;
    }
    let in_students_area: Vec<&AnnexureCandidate> = usable
        .iter()
        .copied()
        .filter(|c| {
            c.area
                .as_deref()
                .map(|a| student_areas.contains(&normalize::area_key(a)))
                .unwrap_or(false)
        })
        .collect();
    let generic: Vec<&AnnexureCandidate> = usable
        .iter()
        .copied()
        .filter(|c| {
            let cat = c.category.as_deref().unwrap_or("").trim().to_uppercase();
            cat != "MAJOR" && cat != "MINOR"
        })
        .collect();
    let pool = if !in_students_area.is_empty() {
        in_students_area
    } else if !generic.is_empty() {
        generic
    } else {
        usable
    };
    pool.into_iter()
        .map(|c| c.short_name.trim().to_string())
        .min_by_key(|n| (!n.ends_with("Co"), n.clone()))
}

/// Annexure candidates per course code (upper-cased) for the student's batch.
async fn load_annexure_candidates(
    pool: &sqlx::PgPool,
    batch_key: &str,
    codes: &[String],
) -> Result<std::collections::HashMap<String, Vec<AnnexureCandidate>>, ApiError> {
    #[derive(sqlx::FromRow)]
    struct Row {
        course_code: String,
        short_name: String,
        area: Option<String>,
        category: Option<String>,
    }
    let mut map: std::collections::HashMap<String, Vec<AnnexureCandidate>> = Default::default();
    if codes.is_empty() {
        return Ok(map);
    }
    let sql = format!(
        r#"SELECT DISTINCT UPPER(TRIM(course_code)) AS course_code, TRIM(short_name) AS short_name, area, category
           FROM app.annexure
           WHERE {} = $1
             AND UPPER(TRIM(course_code)) = ANY($2)
             AND TRIM(COALESCE(short_name, '')) <> ''"#,
        normalize::batch_sql("batch")
    );
    let rows = sqlx::query_as::<_, Row>(&sql)
        .bind(batch_key)
        .bind(codes)
        .fetch_all(pool)
        .await?;
    for r in rows {
        map.entry(r.course_code).or_default().push(AnnexureCandidate {
            short_name: r.short_name,
            area: r.area,
            category: r.category,
        });
    }
    Ok(map)
}

pub async fn load_audit(
    pool: &sqlx::PgPool,
    student_id: &str,
    batch_key: &str,
    student_areas: &[String],
) -> Result<(Vec<AuditCourse>, Vec<AuditCourse>, CreditsSummary), ApiError> {
    let sql = format!(
        r#"SELECT UPPER(TRIM(course_code)) AS course_code,
       MAX(course_title)        AS course_title,
       UPPER(TRIM(enrollment_status)) AS enrollment_status,
       MAX(term_name)           AS term_name,
       MAX(COALESCE(course_credits_attempted, 0))::float8 AS credits_attempted,
       MAX(COALESCE(course_credits_earned, 0))::float8    AS credits_earned,
       MAX(grade)               AS grade,
       MAX(discipline_req_shortname) AS requirement,
       MAX(total_required_credits)::float8 AS total_required
FROM app.degreeprogressaudit
WHERE student_id = $1
  AND course_code IS NOT NULL AND TRIM(course_code) <> ''
  AND {} = $2
GROUP BY UPPER(TRIM(course_code)), UPPER(TRIM(enrollment_status))"#,
        normalize::batch_sql("class_year")
    );

    let rows = sqlx::query_as::<_, AuditDbRow>(&sql)
        .bind(student_id)
        .bind(batch_key)
        .fetch_all(pool)
        .await?;

    // Audit rows with no requirement short name (Year 1 / Foundation courses etc.) are classified from the
    // annexure for the student's batch instead of being lumped under "Unclassified".
    let blank_codes: Vec<String> = rows
        .iter()
        .filter(|r| r.requirement.as_deref().map_or(true, |s| s.trim().is_empty()))
        .map(|r| r.course_code.trim().to_uppercase())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let annexure = load_annexure_candidates(pool, batch_key, &blank_codes).await?;
    let requirement_of = |r: &AuditDbRow| -> Option<String> {
        match r.requirement.as_deref().map(str::trim) {
            Some(s) if !s.is_empty() => Some(s.to_string()),
            _ => annexure
                .get(&r.course_code.trim().to_uppercase())
                .and_then(|c| pick_short_name(c, student_areas)),
        }
    };

    let mut completed = Vec::new();
    let mut completed_codes = HashSet::new();
    let mut enrolled_candidates = Vec::new();
    let mut max_total_required: Option<f64> = None;
    let mut req_map: BTreeMap<String, (f64, f64)> = BTreeMap::new();

    for r in &rows {
        if let Some(tr) = r.total_required {
            max_total_required = Some(max_total_required.map_or(tr, |m| m.max(tr)));
        }
    }

    for r in &rows {
        let code = r.course_code.trim().to_uppercase();
        let status = r
            .enrollment_status
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_uppercase();
        let earned = r.credits_earned.unwrap_or(0.0);
        let attempted = r.credits_attempted.unwrap_or(0.0);
        let resolved = requirement_of(r);
        let req_name = resolved.clone().unwrap_or_else(|| NOT_IN_ANNEXURE.to_string());

        if status == "COMPLETED" || earned > 0.0 {
            completed_codes.insert(code.clone());
            completed.push(AuditCourse {
                course_code: code,
                course_title: r.course_title.clone(),
                term_name: r.term_name.clone(),
                credits: earned,
                grade: r.grade.clone(),
                requirement: resolved,
            });
            let entry = req_map.entry(req_name).or_insert((0.0, 0.0));
            entry.0 += earned;
        } else if status == "ENROLLED" {
            enrolled_candidates.push((code, r, attempted, req_name));
        }
    }

    let mut enrolled = Vec::new();
    for (code, r, attempted, req_name) in enrolled_candidates {
        if !completed_codes.contains(&code) {
            enrolled.push(AuditCourse {
                course_code: code,
                course_title: r.course_title.clone(),
                term_name: r.term_name.clone(),
                credits: attempted,
                grade: r.grade.clone(),
                requirement: requirement_of(r),
            });
            let entry = req_map.entry(req_name).or_insert((0.0, 0.0));
            entry.1 += attempted;
        }
    }

    let total_earned: f64 = completed.iter().map(|c| c.credits).sum();
    let total_enrolled: f64 = enrolled.iter().map(|c| c.credits).sum();

    let by_requirement: Vec<RequirementCredits> = req_map
        .into_iter()
        .map(|(short_name, (earned, enrolled))| RequirementCredits {
            short_name,
            earned,
            enrolled,
        })
        .collect();

    let credits = CreditsSummary {
        total_earned,
        total_enrolled,
        total_required: max_total_required,
        by_requirement,
    };

    Ok((completed, enrolled, credits))
}

pub async fn load_catalogue(
    pool: &sqlx::PgPool,
    batch_key: &str,
    kind: &str,
) -> Result<Vec<String>, ApiError> {
    let sql = format!(
        r#"SELECT MIN(TRIM(a.area)) AS name
FROM app.annexure a
WHERE {} = $1
  AND UPPER(TRIM(COALESCE(a.category, ''))) = $2
  AND TRIM(COALESCE(a.area, '')) <> ''
GROUP BY {}
ORDER BY 1"#,
        normalize::batch_sql("a.batch"),
        normalize::area_sql("a.area")
    );

    let rows: Vec<String> = sqlx::query_scalar(&sql)
        .bind(batch_key)
        .bind(kind.trim().to_uppercase())
        .fetch_all(pool)
        .await?;

    Ok(rows)
}

pub async fn load_program_rows(
    pool: &sqlx::PgPool,
    batch_key: &str,
    kind: &str,
    program_name: &str,
) -> Result<Vec<AnnexureRow>, ApiError> {
    let sql = format!(
        r#"SELECT UPPER(TRIM(a.course_code)) AS course_code,
       a.course_title,
       COALESCE(NULLIF(a.credits::text, '')::float8, 0) AS credits,
       a.semester,
       {} AS year_no,
       a.attribute,
       NULLIF(BTRIM(a.short_name), '') AS short_name
FROM app.annexure a
WHERE {} = $1
  AND UPPER(TRIM(COALESCE(a.category, ''))) = $2
  AND {} = $3
  AND TRIM(COALESCE(a.course_code, '')) <> ''"#,
        normalize::year_number_sql("a.year"),
        normalize::batch_sql("a.batch"),
        normalize::area_sql("a.area")
    );

    let rows = sqlx::query_as::<_, AnnexureRow>(&sql)
        .bind(batch_key)
        .bind(kind.trim().to_uppercase())
        .bind(normalize::area_key(program_name))
        .fetch_all(pool)
        .await?;

    Ok(rows)
}

pub async fn build_snapshot(
    pool: &sqlx::PgPool,
    student_id: &str,
    academic_year: &str,
) -> Result<(Snapshot, String), ApiError> {
    let (mut profile, batch_key) = load_profile(pool, student_id)
        .await?
        .ok_or(ApiError::NotFound("Student record not found"))?;

    let current_year = if !academic_year.trim().is_empty() {
        load_current_year(pool, &batch_key, academic_year).await?
    } else {
        None
    };
    profile.current_year = current_year;

    let student_areas: Vec<String> = [&profile.major, &profile.secondary_major, &profile.minor]
        .iter()
        .filter_map(|n| n.as_deref())
        .filter(|n| !n.trim().is_empty())
        .map(normalize::area_key)
        .collect();
    let (completed, enrolled, credits) =
        load_audit(pool, student_id, &batch_key, &student_areas).await?;

    let snapshot = Snapshot {
        generated_at: chrono::Utc::now().to_rfc3339(),
        student: profile,
        credits,
        completed,
        enrolled,
    };

    Ok((snapshot, batch_key))
}

pub async fn build_proposal(
    pool: &sqlx::PgPool,
    batch_key: &str,
    current_year: Option<i32>,
    completed_codes: &HashSet<String>,
    enrolled_codes: &HashSet<String>,
    requested_major: Option<&str>,
    requested_minor: Option<&str>,
) -> Result<Proposal, ApiError> {
    let major = if let Some(major_name) = requested_major {
        let catalogue = load_catalogue(pool, batch_key, "MAJOR").await?;
        let target_key = normalize::area_key(major_name);
        let exact_name = catalogue
            .iter()
            .find(|n| normalize::area_key(n) == target_key)
            .ok_or(ApiError::Validation(
                "Selected program is not available for your batch",
            ))?;
        let rows = load_program_rows(pool, batch_key, "MAJOR", exact_name).await?;
        Some(build_program_plan(
            exact_name,
            "MAJOR",
            &rows,
            completed_codes,
            enrolled_codes,
            current_year,
        ))
    } else {
        None
    };

    let minor = if let Some(minor_name) = requested_minor {
        let catalogue = load_catalogue(pool, batch_key, "MINOR").await?;
        let target_key = normalize::area_key(minor_name);
        let exact_name = catalogue
            .iter()
            .find(|n| normalize::area_key(n) == target_key)
            .ok_or(ApiError::Validation(
                "Selected program is not available for your batch",
            ))?;
        let rows = load_program_rows(pool, batch_key, "MINOR", exact_name).await?;
        Some(build_program_plan(
            exact_name,
            "MINOR",
            &rows,
            completed_codes,
            enrolled_codes,
            current_year,
        ))
    } else {
        None
    };

    Ok(Proposal { major, minor })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cand(short: &str, area: &str, category: &str) -> AnnexureCandidate {
        AnnexureCandidate {
            short_name: short.to_string(),
            area: Some(area.to_string()),
            category: Some(category.to_string()),
        }
    }

    fn areas(names: &[&str]) -> Vec<String> {
        names.iter().map(|n| normalize::area_key(n)).collect()
    }

    #[test]
    fn pick_short_name_none_when_course_not_in_annexure() {
        assert_eq!(pick_short_name(&[], &areas(&["Computer Science and Design"])), None);
    }

    #[test]
    fn pick_short_name_ignores_blank_short_names() {
        let c = vec![cand("  ", "Psychology", "Major")];
        assert_eq!(pick_short_name(&c, &[]), None);
    }

    #[test]
    fn pick_short_name_single_candidate_wins() {
        let c = vec![cand("FnCo", "Foundation Core", "Foundation Core")];
        assert_eq!(pick_short_name(&c, &[]), Some("FnCo".to_string()));
    }

    #[test]
    fn pick_short_name_prefers_the_students_own_major_area() {
        let c = vec![
            cand("MjCo", "Computer Science and Design", "Major"),
            cand("UoKSSC", "Computer Science and Design", "UoK - Social Sciences"),
            cand("MjEl", "Communication Studies", "Major"),
        ];
        assert_eq!(
            pick_short_name(&c, &areas(&["Computer Science and Design"])),
            Some("MjCo".to_string())
        );
    }

    #[test]
    fn pick_short_name_falls_back_to_university_category_when_no_area_matches() {
        // DMAC101-like: Major/Minor rows belong to other students' programmes, the UoK row is the generic one.
        let c = vec![
            cand("MjCo", "Digital Marketing and Communications", "Major"),
            cand("MjEl", "Communication Studies", "Major"),
            cand("MnCo", "Digital Marketing and Communications", "Minor"),
            cand("UoKSSC", "Digital Marketing and Communications", "UoK - Social Sciences"),
        ];
        assert_eq!(
            pick_short_name(&c, &areas(&["Computer Science and Design"])),
            Some("UoKSSC".to_string())
        );
    }

    #[test]
    fn pick_short_name_prefers_core_over_elective_inside_the_matching_area() {
        let c = vec![
            cand("MjEl", "Psychology", "Major"),
            cand("MjCo", "Psychology", "Major"),
        ];
        assert_eq!(pick_short_name(&c, &areas(&["Psychology"])), Some("MjCo".to_string()));
    }

    #[test]
    fn pick_short_name_is_deterministic_when_only_major_minor_rows_remain() {
        let c = vec![
            cand("MnEl", "Psychology", "Minor"),
            cand("MjEl", "Psychology", "Major"),
        ];
        assert_eq!(pick_short_name(&c, &[]), Some("MjEl".to_string()));
    }

    fn make_row(code: &str, year: Option<i32>, credits: f64, attr: &str, short: &str) -> AnnexureRow {
        AnnexureRow {
            course_code: code.to_string(),
            course_title: Some(format!("Title {}", code)),
            credits,
            semester: Some("I".to_string()),
            year_no: year,
            attribute: Some(attr.to_string()),
            short_name: Some(short.to_string()),
        }
    }

    #[test]
    fn test_duplicate_course_keeps_larger_credits() {
        let rows = vec![
            make_row("CS101", Some(1), 3.0, "CORE", "MjCo"),
            make_row("CS101", Some(1), 4.0, "CORE", "MjCo"),
        ];
        let plan = build_program_plan(
            "Computer Science",
            "MAJOR",
            &rows,
            &HashSet::new(),
            &HashSet::new(),
            Some(1),
        );
        assert_eq!(plan.years.len(), 1);
        assert_eq!(plan.years[0].core.len(), 1);
        assert_eq!(plan.years[0].core[0].credits, 4.0);
    }

    #[test]
    fn test_catch_up_and_current_year_flags() {
        let rows = vec![
            make_row("CS101", Some(2), 3.0, "CORE", "MjCo"),
            make_row("CS201", Some(3), 3.0, "CORE", "MjCo"),
            make_row("CS301", Some(4), 3.0, "CORE", "MjCo"),
        ];
        let plan = build_program_plan(
            "Computer Science",
            "MAJOR",
            &rows,
            &HashSet::new(),
            &HashSet::new(),
            Some(3),
        );
        let y2 = plan.years.iter().find(|y| y.year == Some(2)).unwrap();
        assert!(y2.is_catch_up);
        assert!(!y2.is_current);

        let y3 = plan.years.iter().find(|y| y.year == Some(3)).unwrap();
        assert!(!y3.is_catch_up);
        assert!(y3.is_current);

        let y4 = plan.years.iter().find(|y| y.year == Some(4)).unwrap();
        assert!(!y4.is_catch_up);
        assert!(!y4.is_current);
    }

    #[test]
    fn test_none_year_goes_last() {
        let rows = vec![
            make_row("GEN01", None, 2.0, "ELECTIVE", "El"),
            make_row("CS101", Some(1), 3.0, "CORE", "MjCo"),
            make_row("CS201", Some(2), 3.0, "CORE", "MjCo"),
        ];
        let plan = build_program_plan(
            "Computer Science",
            "MAJOR",
            &rows,
            &HashSet::new(),
            &HashSet::new(),
            Some(1),
        );
        assert_eq!(plan.years.len(), 3);
        assert_eq!(plan.years[0].year, Some(1));
        assert_eq!(plan.years[1].year, Some(2));
        assert_eq!(plan.years[2].year, None);
        assert_eq!(plan.years[2].label, "Year not specified");
    }

    #[test]
    fn test_core_elective_split() {
        let rows = vec![
            make_row("C1", Some(1), 3.0, "CORE", "other"),
            make_row("C2", Some(1), 3.0, "ELECTIVE", "MjCo"),
            make_row("E1", Some(1), 3.0, "ELECTIVE", "other"),
        ];
        let plan = build_program_plan(
            "Computer Science",
            "MAJOR",
            &rows,
            &HashSet::new(),
            &HashSet::new(),
            Some(1),
        );
        assert_eq!(plan.years[0].core.len(), 2);
        assert_eq!(plan.years[0].electives.len(), 1);
        assert_eq!(plan.years[0].electives[0].course_code, "E1");
    }

    #[test]
    fn test_remaining_credits_never_negative() {
        let rows = vec![make_row("C1", Some(1), 3.0, "CORE", "MjCo")];
        let mut completed = HashSet::new();
        completed.insert("C1".to_string());
        let mut enrolled = HashSet::new();
        enrolled.insert("C1".to_string());

        let plan = build_program_plan("Computer Science", "MAJOR", &rows, &completed, &enrolled, Some(1));
        assert!(plan.totals.core_credits_remaining >= 0.0);
    }

    #[test]
    fn test_completed_beats_enrolled() {
        let rows = vec![make_row("C1", Some(1), 3.0, "CORE", "MjCo")];
        let mut completed = HashSet::new();
        completed.insert("C1".to_string());
        let mut enrolled = HashSet::new();
        enrolled.insert("C1".to_string());

        let plan = build_program_plan("Computer Science", "MAJOR", &rows, &completed, &enrolled, Some(1));
        assert_eq!(plan.years[0].core[0].status, "COMPLETED");
    }
}
