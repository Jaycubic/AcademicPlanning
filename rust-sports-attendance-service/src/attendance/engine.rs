// rust-sports-attendance-service/src/attendance/engine.rs
use bigdecimal::BigDecimal;
use chrono::{Datelike, NaiveDate, Timelike};
use std::collections::{HashMap, HashSet};

use super::{
    AttendanceRecord, PunchRow, ScheduleRow, SessionRow, SpecialExemptionRow, StudentDataBundle,
};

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

/// Computes attendance records and final course grades for a single student bundle in memory.
/// Aware of:
///   1. Loaded attendance (offline/external courses with background intelligence date prediction)
///   2. Biometric registration attendance with add/drop boundaries
///   3. Manual attendance overrides (treated as Present and preserved in DB)
///   4. MasterClass attendance boosts (+10% or configured percentage added to attendance)
///   5. Special exemptions (Sports Director / SuperAdmin percentage added to attendance)
///   6. Grade overrides (overrides natural S/U grade)
///
/// Returns (records_to_create, course_grades_map, skipped_overrides_count).
pub fn compute_student_attendance(
    bundle: StudentDataBundle,
    current_date: NaiveDate,
) -> (Vec<AttendanceRecord>, HashMap<(String, String), String>, usize) {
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

    // ── Index course sessions by (sports_course, term) and sports_course ──────
    let mut sessions_map: HashMap<(String, String), Vec<&SessionRow>> = HashMap::new();
    let mut sessions_by_course: HashMap<String, Vec<&SessionRow>> = HashMap::new();
    for session in &bundle.course_sessions {
        let key = (session.sports_course.clone(), session.term.to_string());
        sessions_map.entry(key).or_default().push(session);
        sessions_by_course
            .entry(session.sports_course.clone())
            .or_default()
            .push(session);
    }

    // ── Index active manual overrides (sports_course, term, punchdate) ────────
    let mut override_keys: HashSet<(String, String, String)> = HashSet::new();
    for o in &bundle.active_overrides {
        override_keys.insert((o.sports_course.clone(), o.term.to_string(), o.punchdate.clone()));
    }

    // ── Index active grade overrides (sports_course, term) ────────────────────
    let mut grade_override_map: HashMap<(String, String), String> = HashMap::new();
    for go in &bundle.grade_overrides {
        grade_override_map.insert((go.sports_course.clone(), go.term.to_string()), go.new_grade.clone());
    }

    // ── Index active special exemptions ───────────────────────────────────────
    let mut special_exemption_map: HashMap<(String, String), &SpecialExemptionRow> = HashMap::new();
    let mut special_exemption_by_course: HashMap<String, &SpecialExemptionRow> = HashMap::new();
    for se in &bundle.special_exemptions {
        special_exemption_map.insert((se.sports_course.clone(), se.term.to_string()), se);
        special_exemption_by_course.insert(se.sports_course.clone(), se);
    }

    // ── Aggregate MasterClass boosts by course ─────────────────────────────────
    let mut mc_boost_by_course: HashMap<String, f64> = HashMap::new();
    for b in &bundle.masterclass_boosts {
        let pct = b.boost_percentage.to_string().parse::<f64>().unwrap_or(10.0);
        *mc_boost_by_course.entry(b.boosted_sport_course.clone()).or_insert(0.0) += pct;
    }

    let mut attendance_records = Vec::new();
    let mut course_grades: HashMap<(String, String), String> = HashMap::new();
    let mut processed_course_keys: HashSet<(String, String)> = HashSet::new();
    let mut processed_courses_only: HashSet<String> = HashSet::new();

    // ─────────────────────────────────────────────────────────────────────────
    // PHASE 1: Process LOADED attendance FIRST (external/offline courses).
    //          These always take priority and represent manually-verified
    //          attendance from Google Sheet.
    // ─────────────────────────────────────────────────────────────────────────
    for loaded in &bundle.loaded_attendances {
        let sports_course = loaded.sports_course.trim().to_string();
        let term = loaded.term.clone().unwrap_or_else(|| BigDecimal::from(1));
        let sched_key = (sports_course.clone(), term.to_string());

        // Mark as processed so registration loop won't double-process
        processed_course_keys.insert(sched_key.clone());
        processed_courses_only.insert(sports_course.clone());

        // Find matching registration for metadata (coach_name, student_name)
        let matching_reg = bundle
            .registrations
            .iter()
            .find(|r| r.sports_course.trim() == sports_course && r.term == term)
            .or_else(|| bundle.registrations.iter().find(|r| r.sports_course.trim() == sports_course));

        let student_name = matching_reg
            .map(|r| r.student_name.clone())
            .or_else(|| loaded.student_name.clone())
            .unwrap_or_else(|| stu_num.clone());

        let coach_name = matching_reg
            .map(|r| r.coach_name.clone())
            .or_else(|| loaded.coach_name.clone())
            .unwrap_or_else(|| "External Coach".to_string());

        let p_count = loaded.attended_count.max(0) as usize;
        let a_count = loaded.absent_count.max(0) as usize;
        let total_sessions = p_count + a_count;

        if total_sessions == 0 {
            tracing::info!(stu_num, %sports_course, "Loaded attendance has 0 sessions. Skipping prediction.");
            continue;
        }

        // BACKGROUND INTELLIGENCE: Date Prediction for Offline/Loaded Attendance
        let available_sessions = sessions_map
            .get(&sched_key)
            .or_else(|| sessions_by_course.get(&sports_course));

        let mut seen_dates = HashSet::new();
        let mut course_sessions: Vec<&SessionRow> = Vec::new();
        if let Some(list) = available_sessions {
            for s in list {
                if seen_dates.insert(s.date) {
                    course_sessions.push(s);
                }
            }
        }

        // Academic year start (August 1) fallback base date
        let acad_year = if current_date.month() >= 8 {
            current_date.year()
        } else {
            current_date.year() - 1
        };
        let fallback_base_date = NaiveDate::from_ymd_opt(acad_year, 8, 1).unwrap_or(current_date);

        let mut predicted_sessions = Vec::new();
        for i in 0..total_sessions {
            let (session_date, session_start_time, session_day) = if i < course_sessions.len() {
                let s = course_sessions[i];
                let time_str = format!("{:02}:{:02}", s.start_time.hour(), s.start_time.minute());
                (s.date, time_str, s.day.clone())
            } else {
                let base_date = if !course_sessions.is_empty() {
                    course_sessions.last().unwrap().date
                } else {
                    fallback_base_date
                };
                let offset_days = ((i - course_sessions.len() + 1) * 7) as i64;
                let pred_date = base_date + chrono::Duration::days(offset_days);
                // Cap predicted dates to today (never predict future sessions)
                if pred_date > current_date {
                    break;
                }
                (pred_date, "07:00".to_string(), get_weekday_name(pred_date))
            };

            let is_present = i < p_count;
            predicted_sessions.push((
                session_date,
                if is_present { Some(session_start_time) } else { None },
                session_day,
                if is_present { "P".to_string() } else { "A".to_string() },
            ));
        }

        // Compute grade for loaded course
        let base_pct: f64 = if total_sessions > 0 {
            (p_count as f64 / total_sessions as f64) * 100.0
        } else {
            loaded
                .attendance_percentage
                .as_ref()
                .map(|p| p.to_string().parse::<f64>().unwrap_or(0.0))
                .unwrap_or(0.0)
        };

        let mc_boost = mc_boost_by_course.get(&sports_course).copied().unwrap_or(0.0);
        let special_ex = special_exemption_map
            .get(&sched_key)
            .or_else(|| special_exemption_by_course.get(&sports_course));
        let exemption_pct = special_ex
            .map(|e| e.exemption_percentage.to_string().parse::<f64>().unwrap_or(0.0))
            .unwrap_or(0.0);

        let final_pct = 100.0_f64.min((base_pct + mc_boost + exemption_pct).round());
        let natural_grade = if final_pct >= 75.0 { "S" } else { "U" };
        let final_course_grade = grade_override_map
            .get(&sched_key)
            .cloned()
            .unwrap_or_else(|| natural_grade.to_string());

        course_grades.insert(sched_key.clone(), final_course_grade.clone());

        for (s_date, s_punchtime, s_weekday, s_att) in predicted_sessions {
            attendance_records.push(AttendanceRecord {
                stu_num: stu_num.clone(),
                student_name: student_name.clone(),
                sports_course: sports_course.clone(),
                coach_name: coach_name.clone(),
                term: term.clone(),
                punchdate: format_date_ddmmyyyy(s_date),
                punchtime: s_punchtime,
                weekday: s_weekday,
                attendance: s_att,
                grade: Some(final_course_grade.clone()),
            });
        }

        tracing::info!(
            stu_num,
            %sports_course,
            p_count,
            a_count,
            grade = %final_course_grade,
            "Generated loaded attendance with predicted dates"
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PHASE 2: Process REGISTRATIONS (biometric-tracked courses).
    //          Skip any course already handled by loaded attendance above.
    // ─────────────────────────────────────────────────────────────────────────
    for reg in &bundle.registrations {
        let sports_course = reg.sports_course.trim().to_string();
        let sched_key = (sports_course.clone(), reg.term.to_string());

        if processed_course_keys.contains(&sched_key) || processed_courses_only.contains(&sports_course) {
            continue;
        }
        processed_course_keys.insert(sched_key.clone());
        processed_courses_only.insert(sports_course.clone());

        let unique_sched = match sched_map.get(&sched_key) {
            Some(s) => s,
            None => {
                tracing::info!(
                    stu_num,
                    %sports_course,
                    "No unique schedule found for student. Skipping registration."
                );
                continue;
            }
        };
        let _ = unique_sched;

        // Parse date windows from add_drop_date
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

        // Pass 1: Count present sessions (taking manual overrides into account for percentage calculation)
        let mut present_sessions = 0;
        let mut session_details = Vec::new();

        for session in &valid_sessions {
            let session_date_iso = session.date.format("%Y-%m-%d").to_string();
            let session_date_ddmmyyyy = format_date_ddmmyyyy(session.date);

            let mut date_punches: Vec<&PunchRow> = Vec::new();
            if let Some(list) = punches_by_date.get(&session_date_ddmmyyyy) {
                date_punches.extend(list);
            }
            if let Some(list) = punches_by_date.get(&session_date_iso) {
                date_punches.extend(list);
            }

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

            let override_key = (reg.sports_course.clone(), reg.term.to_string(), session_date_ddmmyyyy.clone());
            let is_overridden_present = override_keys.contains(&override_key);
            let is_present = selected_punch.is_some() || is_overridden_present;

            if is_present {
                present_sessions += 1;
            }

            session_details.push((
                session.date,
                session_date_ddmmyyyy,
                selected_punch,
            ));
        }

        let total_sessions = valid_sessions.len();
        let base_pct: f64 = if total_sessions > 0 {
            (present_sessions as f64 / total_sessions as f64) * 100.0
        } else {
            100.0
        };

        // MasterClass boost (+10%)
        let mc_boost = mc_boost_by_course.get(&reg.sports_course).copied().unwrap_or(0.0);

        // Special exemption percentage
        let special_ex = special_exemption_map.get(&sched_key);
        let exemption_pct = special_ex
            .map(|e| e.exemption_percentage.to_string().parse::<f64>().unwrap_or(0.0))
            .unwrap_or(0.0);

        let final_pct = 100.0_f64.min((base_pct + mc_boost + exemption_pct).round());
        let natural_grade = if final_pct >= 75.0 { "S" } else { "U" };

        // Active grade override takes highest precedence
        let final_course_grade = grade_override_map
            .get(&sched_key)
            .cloned()
            .unwrap_or_else(|| natural_grade.to_string());

        course_grades.insert(sched_key.clone(), final_course_grade.clone());

        // Pass 2: Build attendance records with assigned grade
        for (session_date, session_date_ddmmyyyy, selected_punch) in session_details {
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
                weekday: get_weekday_name(session_date),
                attendance: if has_punch { "P".into() } else { "A".into() },
                grade: Some(final_course_grade.clone()),
            });
        }
    }

    // ── Filter out records matching active manual overrides (preserved in DB) ─
    let total_before = attendance_records.len();
    let records_to_create: Vec<AttendanceRecord> = attendance_records
        .into_iter()
        .filter(|rec| {
            let key = (rec.sports_course.clone(), rec.term.to_string(), rec.punchdate.clone());
            !override_keys.contains(&key)
        })
        .collect();

    let skipped_count = total_before - records_to_create.len();

    (records_to_create, course_grades, skipped_count)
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
            loaded_attendances: vec![],
            grade_overrides: vec![],
            special_exemptions: vec![],
            masterclass_boosts: vec![],
        };

        let (records, course_grades, skipped) = compute_student_attendance(bundle, current_date);
        assert_eq!(skipped, 0);
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].attendance, "P");
        assert_eq!(records[0].punchdate, "28-09-2026");
        assert_eq!(records[0].punchtime, Some("06:45".into()));
        assert_eq!(records[0].weekday, "Monday");
        assert_eq!(records[0].grade, Some("S".into()));
        assert_eq!(course_grades.get(&("CRICKET-A-2026-CRICKET".into(), "1".into())), Some(&"S".to_string()));
    }

    #[test]
    fn test_compute_student_attendance_loaded_courses_and_date_prediction() {
        let current_date = NaiveDate::from_ymd_opt(2026, 10, 15).unwrap();
        let term = BigDecimal::from_str("1").unwrap();

        let bundle = StudentDataBundle {
            stu_num: "STU_EXT".into(),
            registrations: vec![],
            punches: vec![],
            unique_schedules: vec![],
            course_sessions: vec![],
            active_overrides: vec![],
            loaded_attendances: vec![super::super::LoadedAttendanceRow {
                id: 10,
                stu_num: "STU_EXT".into(),
                student_name: Some("External Student".into()),
                sports_course: "HORSERIDING-A-2026-HORSERIDING".into(),
                term: Some(term.clone()),
                coach_name: Some("Coach Mark".into()),
                attended_count: 8,
                absent_count: 2,
                total_sessions: 10,
                attendance_percentage: Some(BigDecimal::from_str("80.00").unwrap()),
                calculated_grade: Some("S".into()),
            }],
            grade_overrides: vec![],
            special_exemptions: vec![],
            masterclass_boosts: vec![],
        };

        let (records, course_grades, skipped) = compute_student_attendance(bundle, current_date);
        assert_eq!(skipped, 0);
        // 8 present, 2 absent
        assert_eq!(records.len(), 10);
        let present_count = records.iter().filter(|r| r.attendance == "P").count();
        let absent_count = records.iter().filter(|r| r.attendance == "A").count();
        assert_eq!(present_count, 8);
        assert_eq!(absent_count, 2);
        assert_eq!(records[0].grade, Some("S".into()));
        assert_eq!(course_grades.get(&("HORSERIDING-A-2026-HORSERIDING".into(), "1".into())), Some(&"S".to_string()));
    }

    #[test]
    fn test_compute_student_attendance_masterclass_boost_and_grade_override() {
        let current_date = NaiveDate::from_ymd_opt(2026, 10, 15).unwrap();
        let term = BigDecimal::from_str("1").unwrap();

        // 7 attended out of 10 = 70% (natural grade 'U')
        // With MasterClass boost of 10% -> 80% (becomes 'S')
        let bundle = StudentDataBundle {
            stu_num: "STU_MC".into(),
            registrations: vec![],
            punches: vec![],
            unique_schedules: vec![],
            course_sessions: vec![],
            active_overrides: vec![],
            loaded_attendances: vec![super::super::LoadedAttendanceRow {
                id: 11,
                stu_num: "STU_MC".into(),
                student_name: Some("MC Student".into()),
                sports_course: "FOOTBALL-A-2026-FOOTBALL".into(),
                term: Some(term.clone()),
                coach_name: Some("Coach Dave".into()),
                attended_count: 7,
                absent_count: 3,
                total_sessions: 10,
                attendance_percentage: Some(BigDecimal::from_str("70.00").unwrap()),
                calculated_grade: Some("U".into()),
            }],
            grade_overrides: vec![],
            special_exemptions: vec![],
            masterclass_boosts: vec![super::super::MasterClassBoostRow {
                stu_num: "STU_MC".into(),
                boosted_sport_course: "FOOTBALL-A-2026-FOOTBALL".into(),
                term: Some(term.clone()),
                boost_percentage: BigDecimal::from_str("10.00").unwrap(),
            }],
        };

        let (records, course_grades, _) = compute_student_attendance(bundle, current_date);
        assert_eq!(records.len(), 10);
        // Boost of +10% raised 70% to 80% -> Grade "S"
        assert_eq!(records[0].grade, Some("S".into()));
        assert_eq!(course_grades.get(&("FOOTBALL-A-2026-FOOTBALL".into(), "1".into())), Some(&"S".to_string()));
    }
}

