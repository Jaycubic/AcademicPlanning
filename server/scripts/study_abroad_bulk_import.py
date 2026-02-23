# scripts/study_abroad_bulk_import.py
import sys
import os
try:
    import pandas as pd
    import psycopg2
    import openpyxl
    import io
    import csv
    import re
    pd.set_option('future.no_silent_downcasting', True)
except ImportError as e:
    import sys
    print(f"ModuleNotFoundError: {str(e)}", file=sys.stderr)
    print("\n[TROUBLESHOOTING] Some required Python libraries are missing.", file=sys.stderr)
    sys.exit(1)

def normalize_header(h):
    if not h: return ""
    s = str(h).strip()
    s = re.sub(r'\.\d+$', '', s)
    s = s.lower()
    s = re.sub(r'[:\(\)\-\.\/\\]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def main():
    if len(sys.argv) < 2:
        print("Usage: python study_abroad_bulk_import.py <excel_file_path>")
        sys.exit(1)

    excel_path = sys.argv[1]
    
    db_host = os.environ.get('DBP_HOST', '127.0.0.1')
    db_name = os.environ.get('DBP_NAME', 'academicplanning')
    db_user = os.environ.get('DBP_USER', 'postgres')
    db_pass = os.environ.get('DBP_PASSWORD', '')
    db_port = os.environ.get('DBP_PORT', '5432')
    
    try:
        print(f"Reading Excel file: {excel_path}...")
        df = pd.read_excel(excel_path)
        print(f"Loaded {len(df)} rows and {len(df.columns)} columns.")

        field_to_header = {
            'student_id': 'CVUE Student Number',
            'course_id': 'Course ID',
            'batch': 'Batch',
            'course_code': 'Course Code',
            'course_name': 'Course Name',
            'credits': 'Credits',
            'flame_course_mapped': 'FLAME Course Mapped',
            'category': 'Category'
        }

        df_headers_norm = {}
        for c in df.columns:
            norm = normalize_header(c)
            if norm:
                df_headers_norm[norm] = c
        
        db_df = pd.DataFrame()
        missing_headers = []
        for db_field, excel_header in field_to_header.items():
            norm_target = normalize_header(excel_header)
            if norm_target in df_headers_norm:
                actual_col = df_headers_norm[norm_target]
                db_df[db_field] = df[actual_col]
            else:
                db_df[db_field] = None
                missing_headers.append(f"{db_field} ({excel_header})")

        if missing_headers:
            print(f"Warning: Missing columns: {', '.join(missing_headers)}")

        print("Cleansing data...")
        string_cols = db_df.columns
        for col in string_cols:
            db_df[col] = db_df[col].astype(str).replace(['nan', 'NaN', 'None', '<NA>'], None)
            db_df[col] = db_df[col].apply(lambda x: re.sub(r'_x[0-9A-Fa-f]{4}_', '', str(x)) if x is not None else x)
            db_df[col] = db_df[col].str.strip()
        
        # Connect to DB
        try:
            conn = psycopg2.connect(host=db_host, database=db_name, user=db_user, password=db_pass, port=db_port)
        except Exception as conn_err:
            print(f"Database connection failed: {str(conn_err)}", file=sys.stderr)
            sys.exit(1)

        cur = conn.cursor()
        
        # Note: Purposely omitting DELETE statement to ensure records are APPENDED as requested.
        print("Appending records to the database...")

        output = io.StringIO()
        db_df.to_csv(output, index=False, header=False, sep=',', na_rep='', quoting=csv.QUOTE_MINIMAL)
        output.seek(0)
        
        columns = ", ".join([f'"{c}"' for c in db_df.columns])
        copy_sql = f"COPY app.study_abroad ({columns}) FROM STDIN WITH (FORMAT CSV, HEADER false, NULL '', DELIMITER ',', QUOTE '\"')"
        
        print(f"Transferring {len(db_df)} records to database...")
        cur.copy_expert(copy_sql, output)
        print(f"Successfully imported {len(db_df)} records.")
        
        conn.commit()
        cur.close()
        conn.close()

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
