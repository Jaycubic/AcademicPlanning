#!/usr/bin/env python3
import pandas as pd
import sqlalchemy
import schedule
import time
import os
from datetime import datetime, timedelta
from sqlalchemy import text
import signal
from dotenv import load_dotenv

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
    # Force cleanup of lock if exists
    lock = 'sportsSyncLock'
    lock_file = f'/tmp/{lock}.lock'
    if os.path.exists(lock_file):
        os.remove(lock_file)
        print(f"[{datetime.now().isoformat()}] Force-removed lock file on shutdown.")
signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)

DELETION_THRESHOLD = 100  # Threshold to prevent massive deletions
LOCK_TIMEOUT = 60  # Max seconds a lock can be held; check and expire old locks

# Create sync_metadata table if not exists
def init_metadata_table():
    metadata_sql = text("""
    CREATE TABLE IF NOT EXISTS app.sync_metadata (
        table_name VARCHAR(50) PRIMARY KEY,
        last_synced TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    """)
    with pg_engine.begin() as conn:
        conn.execute(metadata_sql)
    # Initialize if not present
    init_sql = text("""
    INSERT INTO app.sync_metadata (table_name, last_synced)
    VALUES ('sportsatt_devicelog1part1', '1900-01-01')
    ON CONFLICT (table_name) DO NOTHING;
    INSERT INTO app.sync_metadata (table_name, last_synced)
    VALUES ('sportsstudent_scheduleanddate', '1900-01-01')
    ON CONFLICT (table_name) DO NOTHING;
    """)
    with pg_engine.begin() as conn:
        conn.execute(init_sql)
    print(f"[{datetime.now().isoformat()}] Initialized sync_metadata table.")

init_metadata_table()

def get_last_synced(table_name):
    qry = text("SELECT last_synced FROM app.sync_metadata WHERE table_name = :table_name")
    with pg_engine.connect() as conn:
        result = conn.execute(qry, {'table_name': table_name})
        row = result.fetchone()
        if row:
            return row[0]
        return datetime(1900, 1, 1)
    return datetime(1900, 1, 1)

def update_last_synced(table_name, timestamp):
    qry = text("""
    UPDATE app.sync_metadata SET last_synced = :timestamp
    WHERE table_name = :table_name
    """)
    with pg_engine.begin() as conn:
        conn.execute(qry, {'table_name': table_name, 'timestamp': timestamp})

def is_lock_expired(lock_file):
    if not os.path.exists(lock_file):
        return True
    mod_time = os.path.getmtime(lock_file)
    return (time.time() - mod_time) > LOCK_TIMEOUT

def acquire_lock(lock_file):
    if os.path.exists(lock_file) and not is_lock_expired(lock_file):
        return False
    try:
        with open(lock_file, 'w') as f:
            f.write(str(time.time()))
        return True
    except Exception:
        return False

def release_lock(lock_file):
    if os.path.exists(lock_file):
        os.remove(lock_file)

def sync_devicelog():
    """Incremental sync for SportsAtt_DeviceLog1Part1: Fetch only recent punches"""
    print(f"[{datetime.now().isoformat()}] Starting devicelog incremental sync...")
    
    last_synced = get_last_synced('sportsatt_devicelog1part1')
    last_date_str = last_synced.strftime('%Y-%m-%d') if last_synced else '1900-01-01'
    
    # Fetch existing IDs locally (only recent to optimize, but for deletion, sample)
    qry_local = "SELECT id FROM app.sportsatt_devicelog1part1"
    local_df = pd.read_sql_query(qry_local, pg_engine)
    local_set = set(local_df['id'].astype(str))
    print(f"[{datetime.now().isoformat()}] Found {len(local_set)} existing IDs locally for devicelog.")
    
    # Fetch only new/changed from source (assuming PunchDate >= last_synced date)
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
    WHERE [PunchDate] >= :last_date OR [PunchDate] IS NULL
    ORDER BY [PunchDate], [PunchTime]
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine, params={'last_date': last_date_str})
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} new records from source devicelog (since {last_date_str}).")
    
    if source_df.empty:
        update_last_synced('sportsatt_devicelog1part1', datetime.now())
        return
    
    source_set = set(source_df['id'].astype(str))
    
    # For logs, assume append-only: skip full deletion, only check for orphans in fetched batch (rare)
    missing = sorted(local_set & source_set - source_set)  # Actually, new ones won't be missing; skip deletion for efficiency
    if missing:
        if len(missing) <= DELETION_THRESHOLD:
            print(f"[{datetime.now().isoformat()}] Deleting {len(missing)} orphan IDs in batch.")
            ids_str = ",".join([f"'{mid}'" for mid in missing])
            delete_sql = text(f"DELETE FROM app.sportsatt_devicelog1part1 WHERE id IN ({ids_str})")
            with pg_engine.begin() as conn:
                conn.execute(delete_sql)
        else:
            print(f"[{datetime.now().isoformat()}] Skipping large deletion in devicelog batch.")
    
    # Upsert new records (logs likely inserts only)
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
    
    # Update last_synced to now
    update_last_synced('sportsatt_devicelog1part1', datetime.now())
    
    # Verify batch counts (not full)
    try:
        batch_local = pd.read_sql_query("SELECT COUNT(*) FROM app.sportsatt_devicelog1part1 WHERE updated_at >= :last_synced", pg_engine, params={'last_synced': last_synced}).iloc[0,0]
        if batch_local != len(records):
            print(f"[{datetime.now().isoformat()}] Warning: Devicelog batch mismatch. Local new: {batch_local}, Fetched: {len(records)}")
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Error verifying devicelog batch: {e}")

def sync_schedule():
    """Incremental sync for SportsStudentScheduleandDate: Fetch only recent changes"""
    print(f"[{datetime.now().isoformat()}] Starting schedule incremental sync...")
    
    last_synced = get_last_synced('sportsstudent_scheduleanddate')
    last_date_str = last_synced.strftime('%Y-%m-%d') if last_synced else '1900-01-01'
    
    # Fetch existing (stu_num, date) locally
    qry_local = """
    SELECT stu_num, date FROM app.sportsstudent_scheduleanddate
    WHERE date >= :last_date
    """
    local_df = pd.read_sql_query(qry_local, pg_engine, params={'last_date': last_date_str})
    local_tuples = set(zip(local_df['stu_num'].astype(str), local_df['date'].astype(str)))
    print(f"[{datetime.now().isoformat()}] Found {len(local_tuples)} existing recent (stu_num, date) locally for schedule.")
    
    # Fetch only recent from source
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
    WHERE [Date] >= :last_date OR [Date] IS NULL
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine, params={'last_date': last_date_str})
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} new records from source schedule (since {last_date_str}).")
    
    if source_df.empty:
        update_last_synced('sportsstudent_scheduleanddate', datetime.now())
        return
    
    source_tuples = set(zip(source_df['stu_num'].astype(str), source_df['date'].astype(str)))
    
    # Detect orphans in batch
    missing = sorted(local_tuples - source_tuples)
    if missing:
        if len(missing) <= DELETION_THRESHOLD:
            print(f"[{datetime.now().isoformat()}] Deleting {len(missing)} orphan (stu_num, date) in schedule batch.")
            delete_values = ",".join([f"('{t[0]}','{t[1]}')" for t in missing])
            delete_sql = text(f"""
            DELETE FROM app.sportsstudent_scheduleanddate
            WHERE (stu_num, date) IN ({delete_values})
            """)
            with pg_engine.begin() as conn:
                conn.execute(delete_sql)
        else:
            print(f"[{datetime.now().isoformat()}] Skipping large deletion in schedule batch.")
    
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
    
    # Update last_synced
    update_last_synced('sportsstudent_scheduleanddate', datetime.now())
    
    # Verify batch
    try:
        batch_local = pd.read_sql_query("SELECT COUNT(*) FROM app.sportsstudent_scheduleanddate WHERE updated_at >= :last_synced", pg_engine, params={'last_synced': last_synced}).iloc[0,0]
        if batch_local != len(records):
            print(f"[{datetime.now().isoformat()}] Warning: Schedule batch mismatch. Local new: {batch_local}, Fetched: {len(records)}")
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Error verifying schedule batch: {e}")

def sync_job():
    """Main sync job: Run both syncs with timeout-aware lock"""
    lock = 'sportsSyncLock'
    lock_file = f'/tmp/{lock}.lock'
    
    if not acquire_lock(lock_file):
        print(f"[{datetime.now().isoformat()}] Lock active (or expired); skipping sync.")
        return
    
    try:
        sync_devicelog()
        sync_schedule()
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Error in sync_job: {e}")
    finally:
        release_lock(lock_file)

# Initial full sync (run once, then incremental)
def initial_full_sync():
    print("Performing initial full sync...")
    # Temporarily set last_synced to 1900 for full fetch
    with pg_engine.begin() as conn:
        conn.execute(text("UPDATE app.sync_metadata SET last_synced = '1900-01-01'"))
    sync_job()
    print("Initial full sync complete.")

# Schedule every 10 seconds; run initial sync first
schedule.every(10).seconds.do(sync_job)

print("Starting sports data sync server...")
# Uncomment next line if you want initial full sync on start
# initial_full_sync()

while running:
    schedule.run_pending()
    time.sleep(1)

mssql_engine.dispose()
pg_engine.dispose()
print(f"[{datetime.now().isoformat()}] Shutdown complete.")