# scripts/excel_bulk_import.py
import sys
import os
try:
    import pandas as pd
    import psycopg2
    from sqlalchemy import create_engine
    import openpyxl
    import io
    import json
    import csv
    # Silence certain pandas warnings
    pd.set_option('future.no_silent_downcasting', True)
except ImportError as e:
    # Handle missing libraries gracefully
    import sys
    print(f"ModuleNotFoundError: {str(e)}", file=sys.stderr)
    print("\n[TROUBLESHOOTING] Some required Python libraries are missing.", file=sys.stderr)
    print("Please run the following command to install them:", file=sys.stderr)
    print("pip install pandas psycopg2-binary sqlalchemy openpyxl", file=sys.stderr)
    sys.exit(1)

def normalize_header(h):
    if not h: return ""
    import re
    s = str(h).strip()
    # Strip pandas duplicate suffix like .1, .2, .3
    # This ensures "Credits Earned.1" normalizes to "credits earned"
    s = re.sub(r'\.\d+$', '', s)
    s = s.lower()
    # Remove special chars and normalize spaces
    s = re.sub(r'[:\(\)\-\.\/\\]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def main():
    if len(sys.argv) < 2:
        print("Usage: python excel_bulk_import.py <excel_file_path>")
        sys.exit(1)

    excel_path = sys.argv[1]
    
    # DB Connection params (Matching server/config/connection.js)
    db_host = os.environ.get('DBP_HOST', '127.0.0.1')
    db_name = os.environ.get('DBP_NAME', 'academicplanning')
    db_user = os.environ.get('DBP_USER', 'postgres')
    db_pass = os.environ.get('DBP_PASSWORD', '')
    db_port = os.environ.get('DBP_PORT', '5432')

    conn_string = f"postgresql://{db_user}:{db_pass}@{db_host}:{db_port}/{db_name}"
    
    try:
        print(f"Reading Excel file: {excel_path}...")
        df = pd.read_excel(excel_path)
        print(f"Loaded {len(df)} rows and {len(df.columns)} columns.")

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
            'enrollment_status': 'Course Enrollment Status',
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
            'degree_awarded': 'Discipline Requirement: Program Discipline: Degree Awarded',
            'degree': 'Program Enrollment: Degree',
            'manual_override': 'Manual Override',
            'parent_text': 'Parent Text',
        }

        # Create a reverse map for the dataframe columns
        # Matches Google Sheets logic: LAST occurrence wins
        df_headers_norm = {}
        for c in df.columns:
            norm = normalize_header(c)
            if norm:
                df_headers_norm[norm] = c
        
        # Build new dataframe with DB field names
        db_df = pd.DataFrame()
        missing_headers = []
        for db_field, excel_header in field_to_header.items():
            # Special case for enrollment_status to allow both 'Course Enrollment Status' and 'Enrollment Status'
            if db_field == 'enrollment_status':
                norm_target_primary = normalize_header(excel_header) # 'Course Enrollment Status'
                norm_target_fallback = normalize_header('Enrollment Status')
                
                if norm_target_primary in df_headers_norm:
                    actual_col = df_headers_norm[norm_target_primary]
                    db_df[db_field] = df[actual_col]
                elif norm_target_fallback in df_headers_norm:
                    actual_col = df_headers_norm[norm_target_fallback]
                    db_df[db_field] = df[actual_col]
                    print(f"Note: Found '{actual_col}' instead of '{excel_header}' for {db_field}.")
                else:
                    db_df[db_field] = None
                continue

            norm_target = normalize_header(excel_header)
            if norm_target in df_headers_norm:
                actual_col = df_headers_norm[norm_target]
                db_df[db_field] = df[actual_col]
            else:
                db_df[db_field] = None
                if db_field in ['student_id', 'class_year', 'course_code']:
                    missing_headers.append(f"{db_field} ({excel_header})")

        if missing_headers:
            print(f"Warning: Missing high-priority columns: {', '.join(missing_headers)}")

        # UPDATED: Drop rows where student_id or student_name is null/empty to avoid Not-Null violations
        before_count = len(db_df)
        db_df = db_df.dropna(subset=['student_id', 'student_name'])
        # Also drop rows where they might be just whitespace or 'None' string
        db_df = db_df[~db_df['student_id'].astype(str).str.strip().str.lower().isin(['nan', 'none', ''])]
        db_df = db_df[~db_df['student_name'].astype(str).str.strip().str.lower().isin(['nan', 'none', ''])]
        after_count = len(db_df)
        if before_count > after_count:
            print(f"Dropped {before_count - after_count} invalid/empty/metadata rows (missing student_id or name).")

        # Post-processing: Handle Data Types
        print("Cleansing data types...")
        # Dates - specify dayfirst=True to avoid warnings
        date_cols = ['admission_date', 'start_date', 'end_date']
        for col in date_cols:
            if col in db_df.columns:
                db_df[col] = pd.to_datetime(db_df[col], dayfirst=True, errors='coerce').dt.strftime('%Y-%m-%d')

        # Integers - pandas often reads them as floats (12.0). Convert to nullable Int64
        int_cols = [
            'total_required_credits', 'remaining_credits_required', 
            'program_credits_attempted', 'program_credits_earned', 
            'term_credits_attempted', 'term_credits_earned', 'term_credits_enrolled', 
            'cumulative_credits_attempted', 'previous_credits_attempted', 
            'course_credits_attempted', 'course_credits_earned', 'credits_offered'
        ]
        for col in int_cols:
            if col in db_df.columns:
                # Convert to numeric first, then round, then Nullable Integer
                db_df[col] = pd.to_numeric(db_df[col], errors='coerce').round().astype('Int64')
 
        # Floats - convert to numeric
        float_cols = [
            'gpa', 'cumulative_gpa', 'term_gpa', 'grade_points_course', 
            'program_grade_points', 'program_quality_points', 'cumulative_quality_points', 
            'quality_points', 'quality_points_transcript', 'term_grade_points', 'previous_quality_points'
        ]
        for col in float_cols:
            if col in db_df.columns:
                db_df[col] = pd.to_numeric(db_df[col], errors='coerce')

        # String Cleanup & Fallbacks
        string_cols = [c for c in db_df.columns if c not in date_cols + int_cols + float_cols + ['ignore_credits_earned', 'ignore_gpa_calc', 'retake', 'manual_override']]
        import re
        for col in string_cols:
            # Strip Excel/XML escape sequences like _x000D_ and non-printable characters
            db_df[col] = db_df[col].astype(str).replace(['nan', 'NaN', 'None', '<NA>'], None)
            db_df[col] = db_df[col].apply(lambda x: re.sub(r'_x[0-9A-Fa-f]{4}_', '', str(x)) if x is not None else x)
            db_df[col] = db_df[col].str.strip()
        
        # Fallback for Scholastic Name / Student Name
        if 'student_name' in db_df.columns and 'scholastic_name' in db_df.columns:
            db_df['scholastic_name'] = db_df['scholastic_name'].fillna(db_df['student_name'])
            db_df['student_name'] = db_df['student_name'].fillna(db_df['scholastic_name'])

        bool_cols = ['ignore_credits_earned', 'ignore_gpa_calc', 'retake', 'manual_override']
        for col in bool_cols:
            if col in db_df.columns:
                db_df[col] = db_df[col].astype(str).str.lower().map({'true': True, 't': True, '1': True, 'yes': True, 'false': False, 'f': False, '0': False, 'no': False})
                db_df[col] = db_df[col].fillna(False)

        # Smart Replacement Logic: Identify unique class_year values
        if 'class_year' in db_df.columns and not db_df['class_year'].isnull().all():
            unique_batches = db_df['class_year'].dropna().unique().tolist()
            print(f"Identified batches in file: {unique_batches}")
            
            try:
                conn = psycopg2.connect(host=db_host, database=db_name, user=db_user, password=db_pass, port=db_port)
            except Exception as conn_err:
                print(f"Database connection failed: {str(conn_err)}", file=sys.stderr)
                print(f"Attempted connection: Host={db_host}, DB={db_name}, User={db_user}", file=sys.stderr)
                sys.exit(1)

            cur = conn.cursor()
            
            if unique_batches:
                batch_str = ", ".join([f"'{str(b)}'" for b in unique_batches])
                delete_sql = f'DELETE FROM app.degreeprogressaudit WHERE class_year IN ({batch_str});'
                print(f"Deleting existing records for batches: {unique_batches}")
                cur.execute(delete_sql)
                print(f"Deleted {cur.rowcount} records.")
            
            # Bulk Insert using COPY
            output = io.StringIO()
            # na_rep='' ensures Nullable types become empty strings in CSV
            # QUOTE_MINIMAL ensures empty values are NOT quoted, allowing Postgres to see them as NULL
            db_df.to_csv(output, index=False, header=False, sep=',', na_rep='', quoting=csv.QUOTE_MINIMAL)
            output.seek(0)
            
            # COPY command
            columns = ", ".join([f'"{c}"' for c in db_df.columns])
            copy_sql = f"COPY app.degreeprogressaudit ({columns}) FROM STDIN WITH (FORMAT CSV, HEADER false, NULL '', DELIMITER ',', QUOTE '\"')"
            
            print(f"Transferring {len(db_df)} records to database...")
            cur.copy_expert(copy_sql, output)
            print(f"Successfully imported {len(db_df)} records.")
            
            conn.commit()
            cur.close()
            conn.close()
        else:
            print("Error: 'class_year' (Program Enrollment: Class Year) column not found or empty. Aborting.", file=sys.stderr)
            sys.exit(1)

        print("SUMMARY: Imported total of {} rows.".format(len(db_df)))
        print("Bulk import process finished.")
        sys.exit(0)

    except Exception as e:
        print(f"Error during bulk import: {str(e)}", file=sys.stderr)
        import traceback
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
