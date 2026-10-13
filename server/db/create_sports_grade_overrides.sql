-- =============================================================================
-- Migration: Add Grade Column to Sports Attendance & Create Grade Overrides Table
-- =============================================================================

-- 1. Add grade column to app.sports_attendance
ALTER TABLE app.sports_attendance ADD COLUMN IF NOT EXISTS grade VARCHAR(5);
CREATE INDEX IF NOT EXISTS ix_sports_att_grade ON app.sports_attendance (grade);

-- 2. Add custom_reason column to app.sports_attendance_overrides (for manual reason input)
ALTER TABLE app.sports_attendance_overrides ADD COLUMN IF NOT EXISTS custom_reason TEXT;

-- 3. Create sports_grade_overrides table
CREATE TABLE IF NOT EXISTS app.sports_grade_overrides (
    id SERIAL PRIMARY KEY,
    stu_num CHAR(10) NOT NULL,
    student_name VARCHAR(80) NOT NULL,
    sports_course VARCHAR(120) NOT NULL,
    term NUMERIC NOT NULL,
    original_grade VARCHAR(5) NOT NULL DEFAULT 'U',
    new_grade VARCHAR(5) NOT NULL DEFAULT 'S',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    override_reason VARCHAR(50) NOT NULL,
    custom_reason TEXT,
    overridden_by_user_id INTEGER NOT NULL,
    overridden_by_username TEXT NOT NULL,
    overridden_by_role TEXT NOT NULL,
    reverted_by_user_id INTEGER,
    reverted_by_username TEXT,
    reverted_at TIMESTAMP WITH TIME ZONE,
    coach_name VARCHAR(60),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uq_grade_override_stu_course_term UNIQUE (stu_num, sports_course, term)
);

-- 4. Create indexes on sports_grade_overrides
CREATE INDEX IF NOT EXISTS ix_grade_override_stu_num ON app.sports_grade_overrides (stu_num);
CREATE INDEX IF NOT EXISTS ix_grade_override_active ON app.sports_grade_overrides (is_active);
CREATE INDEX IF NOT EXISTS ix_grade_override_stu_course_term ON app.sports_grade_overrides (stu_num, sports_course, term, is_active);

-- 5. Backfill existing sports attendance records with initial grades
--    INCLUDING MasterClass attendance boosts.
--
--    Logic:
--      base_pct   = (present sessions / total sessions) * 100
--      mc_boost   = SUM of boost_percentage from app.sports_masterclass_attendance_boost
--                   WHERE attended = true AND boosted_sport_course matches
--      final_pct  = LEAST(100, base_pct + mc_boost)
--      grade      = 'S' if final_pct >= 75, else 'U'
--
--    Active grade overrides (from app.sports_grade_overrides) take precedence:
--      If an active override exists for (stu_num, sports_course, term),
--      the overridden new_grade is used instead of the calculated grade.

WITH base_attendance AS (
    -- Base attendance percentage per student/course/term
    SELECT
        stu_num,
        sports_course,
        term,
        COUNT(CASE WHEN attendance IN ('P', 'A') THEN 1 END) AS total_sessions,
        COUNT(CASE WHEN attendance = 'P' THEN 1 END)         AS present_sessions
    FROM app.sports_attendance
    GROUP BY stu_num, sports_course, term
),
mc_boosts AS (
    -- MasterClass attendance boost totals per student/course
    SELECT
        stu_num,
        boosted_sport_course AS sports_course,
        COALESCE(SUM(boost_percentage), 0) AS total_boost
    FROM app.sports_masterclass_attendance_boost
    WHERE attended = true
    GROUP BY stu_num, boosted_sport_course
),
active_overrides AS (
    -- Active grade overrides take precedence
    SELECT stu_num, sports_course, term, new_grade
    FROM app.sports_grade_overrides
    WHERE is_active = true
),
final_grades AS (
    SELECT
        ba.stu_num,
        ba.sports_course,
        ba.term,
        -- base percentage
        CASE WHEN ba.total_sessions > 0
             THEN ROUND((ba.present_sessions::numeric / ba.total_sessions::numeric) * 100, 2)
             ELSE 100
        END AS base_pct,
        -- MasterClass boost
        COALESCE(mc.total_boost, 0) AS mc_boost,
        -- final percentage capped at 100
        LEAST(100,
            CASE WHEN ba.total_sessions > 0
                 THEN ROUND((ba.present_sessions::numeric / ba.total_sessions::numeric) * 100, 2)
                 ELSE 100
            END + COALESCE(mc.total_boost, 0)
        ) AS final_pct,
        -- Grade override takes precedence if active
        ao.new_grade AS override_grade
    FROM base_attendance ba
    LEFT JOIN mc_boosts mc
        ON mc.stu_num = ba.stu_num
       AND mc.sports_course = ba.sports_course
    LEFT JOIN active_overrides ao
        ON ao.stu_num = ba.stu_num
       AND ao.sports_course = ba.sports_course
       AND ao.term = ba.term
)
UPDATE app.sports_attendance sa
SET grade = COALESCE(
    fg.override_grade,                               -- 1st priority: active grade override
    CASE WHEN fg.final_pct >= 75 THEN 'S' ELSE 'U' END  -- 2nd priority: calculated from base + MC boost
)
FROM final_grades fg
WHERE sa.stu_num     = fg.stu_num
  AND sa.sports_course = fg.sports_course
  AND sa.term          = fg.term
  AND sa.grade IS NULL;
