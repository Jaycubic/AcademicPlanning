import sys
import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()

def bulk_import(csv_file_path):
    conn = None
    try:
        conn = psycopg2.connect(
            host=os.getenv('DBP_HOST', '127.0.0.1'),
            database=os.getenv('DBP_NAME', 'academicplanning'),
            user=os.getenv('DBP_USER', 'postgres'),
            password=os.getenv('DBP_PASSWORD', ''),
            port=os.getenv('DBP_PORT', '5432')
        )
        cur = conn.cursor()
        
        # Table name: specialization_courses_prereq
        # Columns in CSV should match order: batch, semester, course_code, course_name, credits, major, minor, pre_req_course_code, area
        
        with open(csv_file_path, 'r', encoding='utf-8') as f:
            # Skip header if it exists
            # f.readline() 
            
            cur.copy_expert("""
                COPY app.specialization_courses_prereq 
                (batch, semester, course_code, course_name, credits, major, minor, pre_req_course_code, area) 
                FROM STDIN WITH (FORMAT CSV, HEADER FALSE)
            """, f)
            
        conn.commit()
        print(f"Successfully imported data from {csv_file_path}")
        cur.close()
    except Exception as e:
        if conn:
            conn.rollback()
        print(f"Error: {e}")
        sys.exit(1)
    finally:
        if conn:
            conn.close()

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python bulk_import_specs_prereq.py <csv_file_path>")
        sys.exit(1)
    
    bulk_import(sys.argv[1])
