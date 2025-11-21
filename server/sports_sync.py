#!/usr/bin/env python3
import pandas as pd
import sqlalchemy
import schedule
import time
from datetime import datetime
from sqlalchemy import text
import signal
import os
from dotenv import load_dotenv  # Assuming .env is loaded; install python-dotenv if needed

# Load environment variables
load_dotenv()

# MSSQL connection (ESSL database)
mssql_url = (
    "mssql+pyodbc://essl:essl@192.168.3.22:1433/etimetracklite1?"
    "driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes"
)
mssql_engine = sqlalchemy.create_engine(mssql_url)

# PostgreSQL connection (local database)
pg_url = (
    f"postgresql://{os.getenv('DBP_USER')}:{os.getenv('DBP_PASSWORD')}"
    f"@{os.getenv('DBP_HOST')}:{os.getenv('DBP_PORT')}/{os.getenv('DBP_NAME')}"
)
pg_engine = sqlalchemy.create_engine(pg_url)

# Flag for graceful shutdown
running = True

def signal_handler(signum, frame):
    global running
    running = False
    print(f"[{datetime.now().isoformat()}] Received signal {signum}, shutting down...")
signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)

DELETION_THRESHOLD = 100  # Threshold to prevent massive deletions

def sync_devicelog():
    """Sync SportsAtt_DeviceLog1Part1 table"""
    print(f"[{datetime.now().isoformat()}] Starting devicelog sync...")
    
    # Fetch existing IDs locally
    qry_local = "SELECT id FROM app.sportsatt_devicelog1part1"
    local_df = pd.read_sql_query(qry_local, pg_engine)
    local_set = set(local_df['id'].astype(str))
    print(f"[{datetime.now().isoformat()}] Found {len(local_set)} existing IDs locally for devicelog.")
    
    # Fetch from source
    qry_source = """
    SELECT
      [ID] AS id,
      [StudentName] AS student_name,
      [PunchDate] AS punch_date,
      [PunchTime] AS punch_time,
      [WeekDay] AS weekday,
      [PA] AS pa,
      [StuNum] AS stu_num
    FROM [dbo].[SportsAtt_DeviceLog1Part1]
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine)
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} records from source devicelog.")
    source_set = set(source_df['id'].astype(str))
    
    # Detect and delete orphans
    missing = sorted(local_set - source_set)
    if len(missing) > DELETION_THRESHOLD:
        print(f"[{datetime.now().isoformat()}] Warning: Too many local-only IDs ({len(missing)} > {DELETION_THRESHOLD}), skipping deletion for devicelog.")
    else:
        if missing:
            print(f"[{datetime.now().isoformat()}] Found {len(missing)} local-only ID(s) for devicelog.")
            ids_str = ",".join([f"'{mid}'" for mid in missing])
            delete_sql = text(f"DELETE FROM app.sportsatt_devicelog1part1 WHERE id IN ({ids_str})")
            with pg_engine.begin() as conn:
                conn.execute(delete_sql)
            print(f"[{datetime.now().isoformat()}] Deleted {len(missing)} local-only IDs for devicelog.")
    
    # Upsert new/updated records
    records = []
    for _, row in source_df.iterrows():
        records.append({
            'id': str(row['id']),
            'student_name': row['student_name'],
            'punch_date': row['punch_date'],
            'punch_time': row['punch_time'],
            'weekday': row['weekday'],
            'pa': row['pa'],
            'stu_num': row['stu_num'],
            'updated_at': datetime.now()
        })
    
    if records:
        sql = text("""
        INSERT INTO app.sportsatt_devicelog1part1 (
          id, student_name, punch_date, punch_time, weekday, pa, stu_num, updated_at
        ) VALUES (
          :id, :student_name, :punch_date, :punch_time, :weekday, :pa, :stu_num, :updated_at
        )
        ON CONFLICT (id) DO UPDATE SET
          student_name = EXCLUDED.student_name,
          punch_date = EXCLUDED.punch_date,
          punch_time = EXCLUDED.punch_time,
          weekday = EXCLUDED.weekday,
          pa = EXCLUDED.pa,
          stu_num = EXCLUDED.stu_num,
          updated_at = EXCLUDED.updated_at
        """)
        try:
            with pg_engine.begin() as conn:
                for chunk in [records[i:i+1000] for i in range(0, len(records), 1000)]:
                    conn.execute(sql, chunk)
            print(f"[{datetime.now().isoformat()}] Upserted {len(records)} records for devicelog.")
        except Exception as e:
            print(f"[{datetime.now().isoformat()}] Error during devicelog upsert: {e}")
    
    # Verify counts
    try:
        local_count = pd.read_sql_query("SELECT COUNT(*) FROM app.sportsatt_devicelog1part1", pg_engine).iloc[0,0]
        source_count = len(source_df)
        if local_count != source_count:
            print(f"[{datetime.now().isoformat()}] Warning: Devicelog counts mismatch. Local: {local_count}, Source: {source_count}")
        else:
            print(f"[{datetime.now().isoformat()}] Devicelog counts match: {local_count}")
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Error verifying devicelog counts: {e}")

def sync_schedule():
    """Sync SportsStudentScheduleandDate table"""
    print(f"[{datetime.now().isoformat()}] Starting schedule sync...")
    
    # Fetch existing (stu_num, date) locally
    qry_local = """
    SELECT stu_num, date FROM app.sportsstudent_scheduleanddate
    """
    local_df = pd.read_sql_query(qry_local, pg_engine)
    local_tuples = set(zip(local_df['stu_num'].astype(str), local_df['date'].astype(str)))
    print(f"[{datetime.now().isoformat()}] Found {len(local_tuples)} existing (stu_num, date) locally for schedule.")
    
    # Fetch from source
    qry_source = """
    SELECT
      [CoachName] AS coach_name,
      [SportsCourse] AS sports_course,
      [StuNum] AS stu_num,
      [StudentName] AS student_name,
      [Day] AS day,
      [Date] AS date,
      [Term] AS term,
      [TimeSlot] AS time_slot
    FROM [dbo].[SportsStudentScheduleandDate]
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine)
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} records from source schedule.")
    source_tuples = set(zip(source_df['stu_num'].astype(str), source_df['date'].astype(str)))
    
    # Detect and delete orphans
    missing = sorted(local_tuples - source_tuples)
    if len(missing) > DELETION_THRESHOLD:
        print(f"[{datetime.now().isoformat()}] Warning: Too many local-only (stu_num, date) ({len(missing)} > {DELETION_THRESHOLD}), skipping deletion for schedule.")
    else:
        if missing:
            print(f"[{datetime.now().isoformat()}] Found {len(missing)} local-only (stu_num, date) for schedule.")
            # Delete using subquery or loop; here using a temp approach
            delete_values = ",".join([f"('{t[0]}','{t[1]}')" for t in missing])
            delete_sql = text(f"""
            DELETE FROM app.sportsstudent_scheduleanddate
            WHERE (stu_num, date) IN ({delete_values})
            """)
            with pg_engine.begin() as conn:
                conn.execute(delete_sql)
            print(f"[{datetime.now().isoformat()}] Deleted {len(missing)} local-only records for schedule.")
    
    # Upsert new/updated records
    records = []
    for _, row in source_df.iterrows():
        records.append({
            'coach_name': row['coach_name'],
            'sports_course': row['sports_course'],
            'stu_num': str(row['stu_num']),
            'student_name': row['student_name'],
            'day': row['day'],
            'date': str(row['date']),
            'term': row['term'],
            'time_slot': row['time_slot'],
            'updated_at': datetime.now()
        })
    
    if records:
        sql = text("""
        INSERT INTO app.sportsstudent_scheduleanddate (
          coach_name, sports_course, stu_num, student_name, day, date, term, time_slot, updated_at
        ) VALUES (
          :coach_name, :sports_course, :stu_num, :student_name, :day, :date, :term, :time_slot, :updated_at
        )
        ON CONFLICT (stu_num, date) DO UPDATE SET
          coach_name = EXCLUDED.coach_name,
          sports_course = EXCLUDED.sports_course,
          student_name = EXCLUDED.student_name,
          day = EXCLUDED.day,
          term = EXCLUDED.term,
          time_slot = EXCLUDED.time_slot,
          updated_at = EXCLUDED.updated_at
        """)
        try:
            with pg_engine.begin() as conn:
                for chunk in [records[i:i+1000] for i in range(0, len(records), 1000)]:
                    conn.execute(sql, chunk)
            print(f"[{datetime.now().isoformat()}] Upserted {len(records)} records for schedule.")
        except Exception as e:
            print(f"[{datetime.now().isoformat()}] Error during schedule upsert: {e}")
    
    # Verify counts
    try:
        local_count = pd.read_sql_query("SELECT COUNT(*) FROM app.sportsstudent_scheduleanddate", pg_engine).iloc[0,0]
        source_count = len(source_df)
        if local_count != source_count:
            print(f"[{datetime.now().isoformat()}] Warning: Schedule counts mismatch. Local: {local_count}, Source: {source_count}")
        else:
            print(f"[{datetime.now().isoformat()}] Schedule counts match: {local_count}")
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Error verifying schedule counts: {e}")

def sync_job():
    """Main sync job: Run both syncs with a simple lock (no Redis for simplicity; add if needed)"""
    lock = 'sportsSyncLock'
    # Simple file-based lock for demo; replace with Redis if available
    lock_file = f'/tmp/{lock}.lock'
    if os.path.exists(lock_file):
        print(f"[{datetime.now().isoformat()}] Previous sync still running; skipping.")
        return
    try:
        with open(lock_file, 'w') as f:
            f.write(str(time.time()))
        
        sync_devicelog()
        sync_schedule()
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Error in sync_job: {e}")
    finally:
        if os.path.exists(lock_file):
            os.remove(lock_file)

# Schedule every 10 seconds
schedule.every(10).seconds.do(sync_job)

print("Starting sports data sync server...")
while running:
    schedule.run_pending()
    time.sleep(1)

mssql_engine.dispose()
pg_engine.dispose()
print(f"[{datetime.now().isoformat()}] Shutdown complete.")