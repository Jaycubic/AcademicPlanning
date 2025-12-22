# server/scripts/bulk_import.py
import sys
import psycopg2
import csv
import os
from psycopg2 import sql

def main():
    if len(sys.argv) != 2:
        print("Usage: python3 bulk_import.py <csv_path>")
        sys.exit(1)

    csv_path = sys.argv[1]

    # Connection params from environment variables
    conn_params = {
        'host': os.environ.get('DBP_HOST', 'localhost'),
        'database': os.environ.get('DBP_NAME', 'academicplanning'),
        'user': os.environ.get('DBP_USER', 'jofrey'),
        'password': os.environ.get('DBP_PASSWORD', '2025'),
        'port': int(os.environ.get('DBP_PORT', 5432))
    }

    try:
        conn = psycopg2.connect(**conn_params)
        cur = conn.cursor()

        # Use COPY for bulk insert (assumes CSV has header, but COPY ignores it with HEADER option)
        with open(csv_path, 'r', encoding='utf-8') as f:
            # Skip header
            csv_reader = csv.reader(f)
            next(csv_reader)  # Skip header

            # For large files, use copy_expert
            copy_sql = """
            COPY app.degreeprogressaudit (
                student_id, student_name, scholastic_name, email, admission_date, gpa, total_required_credits,
                remaining_credits_required, program_credits_attempted, program_credits_earned,
                program_grade_points, program_quality_points, discipline_description, major, minor, class_year,
                my_term, pe_pathway_id, enrollment_status, term_name, term_credits_attempted, term_credits_earned,
                term_credits_enrolled, cumulative_credits_attempted, cumulative_gpa, cumulative_quality_points,
                term_gpa, term_grade_points, quality_points, quality_points_transcript, previous_credits_attempted,
                previous_quality_points, course_connection_id, course_offering_id, course_code, course_title,
                section_id, start_date, end_date, ignore_credits_earned, ignore_gpa_calc, course_credits_attempted,
                course_credits_earned, credits_offered, grade, retake, grade_points_course, grade_result,
                pe_group_name, plan_requirement_name, discipline_req_shortname, parent_pe_discipline_req_name,
                degree_awarded, degree, manual_override, parent_text
            ) FROM STDIN WITH (FORMAT CSV, HEADER false, NULL '', DELIMITER ',', QUOTE '"', ESCAPE '"')
            """
            cur.copy_expert(copy_sql, f)

        conn.commit()
        print(f"Bulk import completed successfully from {csv_path}")
        cur.close()
        conn.close()
        sys.exit(0)

    except Exception as e:
        import traceback
        print(f"Error during bulk import: {str(e)}", file=sys.stderr)
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()