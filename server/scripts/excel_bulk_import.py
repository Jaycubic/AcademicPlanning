import sys
import os
import pandas as pd
import psycopg2
from sqlalchemy import create_engine
import io
import json

def normalize_header(h):
    if not h: return ""
    return str(h).strip().lower().replace(":", " ").replace("(", " ").replace(")", " ").replace("-", " ").replace(".", " ").replace("/", " ").replace("\\", " ").replace("  ", " ").strip()

def main():
    if len(sys.argv) < 2:
        print("Usage: python excel_bulk_import.py <excel_file_path>")
        sys.exit(1)

    excel_path = sys.argv[1]
    
    # DB Connection params
    db_host = os.environ.get('DBP_HOST', 'localhost')
    db_name = os.environ.get('DBP_NAME', 'academicplanning')
    db_user = os.environ.get('DBP_USER', 'jofrey')
    db_pass = os.environ.get('DBP_PASSWORD', '2025')
    db_port = os.environ.get('DBP_PORT', '5432')

    conn_string = f"postgresql://{db_user}:{db_pass}@{db_host}:{db_port}/{db_name}"
    
    try:
        print(f"Reading Excel file: {excel_path}...")
        # engine='calamine' or 'openpyxl' depends on file type. pandas usually detects.
        # For very big files, we might need chunks or specific engines.
        df = pd.read_excel(excel_path)
        print(f"Loaded {len(df)} rows.")

        # Header Mapping (Mirroring degreeProgressAuditController.js fieldToHeader)
        field_to_header = {
            'student_id': 'CVUE Student Number',
            'student_name': 'Contact: Full Name',
            'scholastic_name': 'Program Enrollment: Contact: Scholastic Name',
            'email': 'Contact: Email',
            'admission_date': 'Program Enrollment: Admission Date',
            'gpa': 'Program Enrollment: GPA',
            'total_required_credits': 'Program Enrollment: Total Required Credits',
            'remaining_credits_required': 'Program Enrollment: Remaining Credits Required',
            'program_credits_attempted': 'Program Enrollment: Credits Attempted',
            'program_credits_earned': 'Program Enrollment: Credits Earned',
            'program_grade_points': 'Program Enrollment: Grade Points',
            'program_quality_points': 'Program Enrollment: Quality Points',
            'discipline_description': 'Program Enrollment: Discipline Description',
            'major': 'Program Enrollment: Major',
            'minor': 'Program Enrollment: Minor',
            'class_year': 'Program Enrollment: Class Year',
            'my_term': 'My Term',
            'pe_pathway_id': 'PE Pathway ID',
            'enrollment_status': 'Enrollment Status',
            'term_name': 'Term: Term Name',
            'term_credits_attempted': 'Credits Attempted',
            'term_credits_earned': 'Credits Earned',
            'term_credits_enrolled': 'Credits Enrolled',
            'cumulative_credits_attempted': 'Cumulative Credit Attempted',
            'cumulative_gpa': 'Cumulative GPA',
            'cumulative_quality_points': 'Cumulative Quality Point',
            'term_gpa': 'GPA',
            'term_grade_points': 'Grade Points',
            'quality_points': 'Quality Points',
            'quality_points_transcript': 'Quality Points (Transcript)',
            'previous_credits_attempted': 'Previous Sum Credit Attempted',
            'previous_quality_points': 'Previous Sum Quality Point',
            'course_connection_id': 'Course Connection ID',
            'course_offering_id': 'Course Offering ID: Course Offering ID',
            'course_code': 'Course Code (Transcript)',
            'course_title': 'Course Offering ID: Course: Transcript Course Name',
            'section_id': 'Course Offering ID: Section ID',
            'start_date': 'Course Offering ID: Start Date',
            'end_date': 'Course Offering ID: End Date',
            'ignore_credits_earned': 'Ignore Credits Earned',
            'ignore_gpa_calc': 'Ignore for GPA calculation',
            'course_credits_attempted': 'Credits Attempted',
            'course_credits_earned': 'Credits Earned',
            'credits_offered': 'Credits Offered',
            'grade': 'Grade',
            'retake': 'Retake',
            'grade_points_course': 'Grade Points',
            'grade_result': 'Grade Result',
            'pe_group_name': 'PE Group: PE Group Name',
            'plan_requirement_name': 'Plan Requirement (Course): Plan Requirement Name',
            'discipline_req_shortname': 'Discipline Req. Shortname',
            'parent_pe_discipline_req_name': 'Parent: PE Discipline Requirement Name',
            'degree_awarded': 'Discipline Requirement: Program Discipline Degree Awarded',
            'degree': 'Program Enrollment: Degree',
            'manual_override': 'Manual Override',
            'parent_text': 'Parent text',
        }

        # Create a reverse map for the dataframe columns
        df_headers_norm = {normalize_header(c): c for c in df.columns}
        
        # Build new dataframe with DB field names
        db_df = pd.DataFrame()
        for db_field, excel_header in field_to_header.items():
            norm_target = normalize_header(excel_header)
            if norm_target in df_headers_norm:
                actual_col = df_headers_norm[norm_target]
                db_df[db_field] = df[actual_col]
                # Special handling for duplicate column names in Excel (like "Credits Attempted")
                # Pandas handles them as .1, .2 etc if they occupy the same space
                # But our map only has one key. 
                # Optimization: if multiple columns match, we might need a more complex logic.
                # For now, we follow the order in field_to_header which mirrors the Google Sheet logic.
            else:
                db_df[db_field] = None

        # Post-processing: Handle Data Types
        date_cols = ['admission_date', 'start_date', 'end_date']
        for col in date_cols:
            if col in db_df.columns:
                db_df[col] = pd.to_datetime(db_df[col], errors='coerce').dt.strftime('%Y-%m-%d')

        bool_cols = ['ignore_credits_earned', 'ignore_gpa_calc', 'retake', 'manual_override']
        for col in bool_cols:
            if col in db_df.columns:
                db_df[col] = db_df[col].astype(str).str.lower().map({'true': True, 't': True, '1': True, 'yes': True, 'false': False, 'f': False, '0': False, 'no': False})
                db_df[col] = db_df[col].fillna(False)

        # Smart Replacement Logic: Identify unique class_year values
        if 'class_year' in db_df.columns:
            unique_batches = db_df['class_year'].dropna().unique().tolist()
            print(f"Identified batches in file: {unique_batches}")
            
            conn = psycopg2.connect(host=db_host, database=db_name, user=db_user, password=db_pass, port=db_port)
            cur = conn.cursor()
            
            if unique_batches:
                batch_str = ", ".join([f"'{str(b)}'" for b in unique_batches])
                delete_sql = f'DELETE FROM app.degreeprogressaudit WHERE class_year IN ({batch_str});'
                print(f"Deleting existing records for batches: {unique_batches}")
                cur.execute(delete_sql)
                print(f"Deleted {cur.rowcount} records.")
            
            # Bulk Insert using COPY
            # Prepare buffer
            output = io.StringIO()
            # We must use proper CSV escaping for copy
            db_df.to_csv(output, index=False, header=False, sep=',', na_rep='', quoting=1)
            output.seek(0)
            
            # COPY command
            columns = ", ".join(db_df.columns)
            copy_sql = f"COPY app.degreeprogressaudit ({columns}) FROM STDIN WITH (FORMAT CSV, HEADER false, NULL '', DELIMITER ',', QUOTE '\"')"
            
            cur.copy_expert(copy_sql, output)
            print(f"Successfully imported {len(db_df)} records.")
            
            conn.commit()
            cur.close()
            conn.close()
        else:
            print("Error: 'class_year' column not found in data. Aborting.")
            sys.exit(1)

        print("Bulk import process finished.")
        sys.exit(0)

    except Exception as e:
        print(f"Error during bulk import: {str(e)}")
        import traceback
        traceback.print_exc()
        sys.exit(1)

if __name__ == "__main__":
    main()
