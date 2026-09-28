// rust-sports-attendance-service/src/attendance/engine.rs
use chrono::{Datelike, NaiveDate};
use std::collections::{HashMap, HashSet};

use super::{AttendanceRecord, PunchRow, ScheduleRow, SessionRow, StudentDataBundle};

/// Converts "HH:MM" formatted time string into minutes since midnight.
pub fn time_to_minutes(time_str: Option<&str>) -> Option<u32> {
    let s = time_str?.trim();
    if s.is_empty() {
        return None;
    }
    let parts: Vec<&str> = s.split(':').collect();
    if parts.len() < 2 {
        return None;
    }
    let h: u32 = parts[0].parse().ok()?;
    let m: u32 = parts[1].parse().ok()?;
    Some(h * 60 + m)
}

/// Parses "DD-MM-YYYY" string into a NaiveDate.
pub fn parse_date_ddmmyyyy(date_str: &str) -> Option<NaiveDate> {
    let parts: Vec<&str> = date_str.trim().split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let d: u32 = parts[0].parse().ok()?;
    let m: u32 = parts[1].parse().ok()?;
    let y: i32 = parts[2].parse().ok()?;
    NaiveDate::from_ymd_opt(y, m, d)
}

/// Formats a NaiveDate into "DD-MM-YYYY" string manipulation.
pub fn format_date_ddmmyyyy(date: NaiveDate) -> String {
    format!("{:02}-{:02}-{:04}", date.day(), date.month(), date.year())
}

/// Returns the full English weekday name (e.g. "Monday").
pub fn get_weekday_name(date: NaiveDate) -> String {
    date.format("%A").to_string()
}

/// Parses add_drop_date string into (strictStartDate, strictEndDate).
/// Supported formats:
///   "DD-MM-YYYY - ENROLLED" -> (Some(start), None)
///   "DD-MM-YYYY - DROPPED"  -> (None, Some(end))
pub fn parse_add_drop_date(add_drop_str: &str) -> (Option<NaiveDate>, Option<NaiveDate>) {
    let s = add_drop_str.trim();
    if s.is_empty() {
        return (None, None);
    }

    let parts: Vec<&str> = s.split(" - ").collect();
    if parts.len() < 2 {
        return (None, None);
    }

    let date_part = parts[0].trim();
    let status_part = parts[1].trim();

    if let Some(event_date) = parse_date_ddmmyyyy(date_part) {
        if status_part.eq_ignore_ascii_case("ENROLLED") {
            (Some(event_date), None)
        } else if status_part.eq_ignore_ascii_case("DROPPED") {
            (None, Some(event_date))
        } else {
            (None, None)
        }
    } else {
        (None, None)
    }
}

/// Computes attendance records for a single student bundle in memory.
/// Returns (records_to_create, skipped_overrides_count).
pub fn compute_student_attendance(
    bundle: StudentDataBundle,
    current_date: NaiveDate,
) -> (Vec<AttendanceRecord>, usize) {
    let stu_num = &bundle.stu_num;

    // ── Index punches by raw date string for fast O(1) lookup ─────────────────
    let mut punches_by_date: HashMap<String, Vec<&PunchRow>> = HashMap::new();
    for punch in &bundle.punches {
        if let Some(ref d) = punch.punch_date {
            let trimmed = d.trim();
            if !trimmed.is_empty() {
                punches_by_date
                    .entry(trimmed.to_string())
                    .or_default()
                    .push(punch);
            }
        }
    }

    // ── Index schedules by (sports_course, term) ──────────────────────────────
    let mut sched_map: HashMap<(String, String), &ScheduleRow> = HashMap::new();
    for sched in &bundle.unique_schedules {
        if let (Some(ref course), Some(ref term)) = (&sched.sports_course, &sched.term) {
            sched_map.insert((course.clone(), term.to_string()), sched);
        }
    }

    // ── Index course sessions by (sports_course, term) ────────────────────────
    let mut sessions_map: HashMap<(String, String), Vec<&SessionRow>> = HashMap::new();
    for session in &bundle.course_sessions {
        sessions_map
            .entry((session.sports_course.clone(), session.term.to_string()))
            .or_default()
            .push(session);
    }

    // ── Index active manual overrides (sports_course, term, punchdate) ────────
    let mut override_keys: HashSet<(String, String, String)> = HashSet::new();
    for o in &bundle.active_overrides {
        override_keys.insert((o.sports_course.clone(), o.term.to_string(), o.punchdate.clone()));
    }

    let mut attendance_records = Vec::new();

    // ── Iterate registrations ─────────────────────────────────────────────────
    for reg in &bundle.registrations {
        let sched_key = (reg.sports_course.clone(), reg.term.to_string());

        let unique_sched = match sched_map.get(&sched_key) {
            Some(s) => s,
            None => {
                tracing::info!(
                    stu_num,
                    sports_course = %reg.sports_course,
                    "No unique schedule found for student. Skipping registration."
                );
                continue;
            }
        };
        let _ = unique_sched; // Confirms valid enrollment schedule

        // Parse date windows
        let (strict_start, strict_end) = parse_add_drop_date(
            reg.add_drop_date.as_deref().unwrap_or(""),
        );

        // Filter sessions according to registration date boundaries and past-session rule
        let sessions = match sessions_map.get(&sched_key) {
            Some(list) => list,
            None => continue,
        };

        let valid_sessions: Vec<&&SessionRow> = sessions
            .iter()
            .filter(|session| {
                let session_date = session.date;

                // Never include future sessions
                if session_date > current_date {
                    return false;
                }

                // Check ENROLLED boundary
                if let Some(start) = strict_start {
                    if session_date < start {
                        return false;
                    }
                }

                // Check DROPPED boundary
                if let Some(end) = strict_end {
                    let effective_end = std::cmp::min(end, current_date);
                    if session_date > effective_end {
                        return false;
                    }
                }

                true
            })
            .collect();

        tracing::debug!(
            stu_num,
            sports_course = %reg.sports_course,
            session_count = valid_sessions.len(),
            "Evaluated valid past sessions for registration"
        );

        // Build attendance record for each session
        for session in valid_sessions {
            let session_date_iso = session.date.format("%Y-%m-%d").to_string();
            let session_date_ddmmyyyy = format_date_ddmmyyyy(session.date);

            // Check punches matching both DD-MM-YYYY and YYYY-MM-DD formats
            let mut date_punches: Vec<&PunchRow> = Vec::new();
            if let Some(list) = punches_by_date.get(&session_date_ddmmyyyy) {
                date_punches.extend(list);
            }
            if let Some(list) = punches_by_date.get(&session_date_iso) {
                date_punches.extend(list);
            }

            // Select earliest punch of the day
            let mut selected_punch: Option<&PunchRow> = None;
            let mut min_time: u32 = u32::MAX;

            for punch in date_punches {
                if let Some(p_min) = time_to_minutes(punch.punch_time.as_deref()) {
                    if p_min < min_time {
                        min_time = p_min;
                        selected_punch = Some(punch);
                    }
                }
            }

            let has_punch = selected_punch.is_some();
            let punch_time = selected_punch.and_then(|p| p.punch_time.clone());

            attendance_records.push(AttendanceRecord {
                stu_num: reg.stu_num.clone(),
                student_name: reg.student_name.clone(),
                sports_course: reg.sports_course.clone(),
                coach_name: reg.coach_name.clone(),
                term: reg.term.clone(),
                punchdate: session_date_ddmmyyyy,
                punchtime: punch_time,
                weekday: get_weekday_name(session.date),
                attendance: if has_punch { "P".into() } else { "A".into() },
            });
        }
    }

    // ── Filter out records matching active overrides (preserved in DB) ────────
    let total_before = attendance_records.len();
    let records_to_create: Vec<AttendanceRecord> = attendance_records
        .into_iter()
        .filter(|rec| {
            let key = (rec.sports_course.clone(), rec.term.to_string(), rec.punchdate.clone());
            !override_keys.contains(&key)
        })
        .collect();

    let skipped_count = total_before - records_to_create.len();

    (records_to_create, skipped_count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use bigdecimal::BigDecimal;
    use std::str::FromStr;

    #[test]
    fn test_time_to_minutes() {
        assert_eq!(time_to_minutes(Some("06:30")), Some(390));
        assert_eq!(time_to_minutes(Some("00:00")), Some(0));
        assert_eq!(time_to_minutes(Some("23:59")), Some(1439));
        assert_eq!(time_to_minutes(None), None);
        assert_eq!(time_to_minutes(Some("")), None);
        assert_eq!(time_to_minutes(Some("invalid")), None);
    }

    #[test]
    fn test_parse_and_format_date() {
        let d = parse_date_ddmmyyyy("28-09-2026").unwrap();
        assert_eq!(d, NaiveDate::from_ymd_opt(2026, 9, 28).unwrap());
        assert_eq!(format_date_ddmmyyyy(d), "28-09-2026");
        assert_eq!(get_weekday_name(d), "Monday");
    }

    #[test]
    fn test_parse_add_drop_date() {
        let (start, end) = parse_add_drop_date("28-09-2026 - ENROLLED");
        assert_eq!(start, Some(NaiveDate::from_ymd_opt(2026, 9, 28).unwrap()));
        assert_eq!(end, None);

        let (start, end) = parse_add_drop_date("15-10-2026 - DROPPED");
        assert_eq!(start, None);
        assert_eq!(end, Some(NaiveDate::from_ymd_opt(2026, 10, 15).unwrap()));

        let (start, end) = parse_add_drop_date("");
        assert_eq!(start, None);
        assert_eq!(end, None);
    }

    #[test]
    fn test_compute_student_attendance_basic() {
        let current_date = NaiveDate::from_ymd_opt(2026, 9, 28).unwrap();
        let term = BigDecimal::from_str("1").unwrap();

        let bundle = StudentDataBundle {
            stu_num: "STU001".into(),
            registrations: vec![super::super::RegistrationRow {
                id: 1,
                sports_course: "CRICKET-A-2026-CRICKET".into(),
                stu_num: "STU001".into(),
                student_name: "Test Student".into(),
                coach_name: "Coach John".into(),
                term: term.clone(),
                add_drop_date: None,
            }],
            punches: vec![PunchRow {
                local_id: 101,
                stu_num: Some("STU001".into()),
                student_name: Some("Test Student".into()),
                punch_date: Some("28-09-2026".into()),
                punch_time: Some("06:45".into()),
                weekday: Some("Monday".into()),
                pa: "P".into(),
            }],
            unique_schedules: vec![ScheduleRow {
                id: 1,
                stu_num: "STU001".into(),
                coach_name: Some("Coach John".into()),
                sports_course: Some("CRICKET-A-2026-CRICKET".into()),
                student_name: Some("Test Student".into()),
                term: Some(term.clone()),
                time_slot: Some("06:00-07:00".into()),
                schedule: None,
            }],
            course_sessions: vec![SessionRow {
                id: 1,
                sports_course: "CRICKET-A-2026-CRICKET".into(),
                day: "Monday".into(),
                date: current_date,
                time_slot: "06:00-07:00".into(),
                start_time: chrono::NaiveTime::from_hms_opt(6, 0, 0).unwrap(),
                end_time: chrono::NaiveTime::from_hms_opt(7, 0, 0).unwrap(),
                term: term.clone(),
            }],
            active_overrides: vec![],
        };

        let (records, skipped) = compute_student_attendance(bundle, current_date);
        assert_eq!(skipped, 0);
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].attendance, "P");
        assert_eq!(records[0].punchdate, "28-09-2026");
        assert_eq!(records[0].punchtime, Some("06:45".into()));
        assert_eq!(records[0].weekday, "Monday");
    }
}
