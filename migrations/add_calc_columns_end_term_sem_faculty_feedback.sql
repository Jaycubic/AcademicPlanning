-- Migration: Add Instructor Calc columns to app.end_term_sem_faculty_feedback
-- Run this script once against your PostgreSQL database.

-- ============================================================
-- PRIMARY FACULTY (after primary_faculty_credits)
-- ============================================================
ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS primary_instructor_calc_1 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS primary_instructor_calc_2 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS primary_instructor_weighted_average numeric;

-- ============================================================
-- SECONDARY FACULTY (after secondary_faculty_credits)
-- ============================================================
ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS secondary_instructor_calc_1 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS secondary_instructor_calc_2 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS secondary_instructor_weighted_average numeric;

-- ============================================================
-- THIRD FACULTY (after third_faculty_credits)
-- ============================================================
ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS third_instructor_calc_1 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS third_instructor_calc_2 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS third_instructor_weighted_average numeric;

-- ============================================================
-- FOURTH FACULTY (after fourth_faculty_credits)
-- ============================================================
ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS fourth_instructor_calc_1 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS fourth_instructor_calc_2 numeric;

ALTER TABLE IF EXISTS app.end_term_sem_faculty_feedback
    ADD COLUMN IF NOT EXISTS fourth_instructor_weighted_average numeric;
