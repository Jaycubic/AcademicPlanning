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

def init_tables():
    # Create tables if not exists
    devicelog_create = text("""
    CREATE TABLE IF NOT EXISTS app.sportsatt_devicelog1part1 (
        id SERIAL PRIMARY KEY,
        student_name VARCHAR(255),
        punch_date VARCHAR(10),
        punch_time VARCHAR(10),
        weekday VARCHAR(20),
        pa VARCHAR(5),
        stu_num VARCHAR(20),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    """)
    schedule_create = text("""
    CREATE TABLE IF NOT EXISTS app.sportsstudent_scheduleanddate (
        id SERIAL PRIMARY KEY,
        coach_name VARCHAR(255),
        sports_course VARCHAR(255),
        stu_num VARCHAR(50),
        student_name VARCHAR(255),
        day VARCHAR(20),
        date VARCHAR(50),
        term VARCHAR(50),
        time_slot VARCHAR(50),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    """)
    # Add unique constraints if not exists
    devicelog_unique = text("""
    ALTER TABLE app.sportsatt_devicelog1part1
    ADD CONSTRAINT IF NOT EXISTS unique_stu_date_time
    UNIQUE (stu_num, punch_date, punch_time);
    """)
    schedule_unique = text("""
    ALTER TABLE app.sportsstudent_scheduleanddate
    ADD CONSTRAINT IF NOT EXISTS unique_stu_date
    UNIQUE (stu_num, date);
    """)
    with pg_engine.begin() as conn:
        conn.execute(devicelog_create)
        conn.execute(schedule_create)
        conn.execute(devicelog_unique)
        conn.execute(schedule_unique)
    print(f"[{datetime.now().isoformat()}] Initialized tables and constraints if not exists.")

init_metadata_table()
init_tables()

def get_last_synced(table_name):
    qry = text("SELECT last_synced FROM app.sync_metadata WHERE table_name = :table_name")
    with pg_engine.connect() as conn:
        result = conn.execute(qry, {'table_name': table_name})
        row = result.fetchone()
        if row:
            return row[0]
        return datetime(1900, 1, 1)

def update_last_synced(table_name, timestamp):
    qry = text("""
    UPDATE app.sync_metadata SET last_synced = :timestamp
    WHERE table_name = :table_name
    """)
    with pg_engine.begin() as conn:
        conn.execute(qry, {'table_name': table_name, 'timestamp': timestamp})

def get_table_count(table_name):
    count_sql = text(f"SELECT COUNT(*) FROM {table_name}")
    with pg_engine.connect() as conn:
        return conn.execute(count_sql).scalar()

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
    """Upsert sync for SportsAtt_DeviceLog1Part1: Fetch recent punches and upsert on (stu_num, punch_date, punch_time)"""
    print(f"[{datetime.now().isoformat()}] Starting devicelog upsert sync...")
   
    last_synced = get_last_synced('sportsatt_devicelog1part1')
    last_date_str = last_synced.strftime('%Y-%m-%d') if last_synced else '1900-01-01'
   
    # Fetch only new from source using CONVERT for proper date comparison
    qry_source = """
    SELECT
      [StudentName] AS student_name,
      [PunchDate] AS punch_date,
      [PunchTime] AS punch_time,
      [WeekDay] AS weekday,
      [PA] AS pa,
      [StuNum] AS stu_num
    FROM [dbo].[SportsAtt_DeviceLog1Part1]
    WHERE CONVERT(date, [PunchDate], 105) >= CAST(? AS date) OR [PunchDate] IS NULL
    ORDER BY CONVERT(date, [PunchDate], 105), [PunchTime]
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine, params=(last_date_str,))
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} records from source devicelog (since {last_date_str}).")
   
    if source_df.empty:
        update_last_synced('sportsatt_devicelog1part1', datetime.now())
        return
   
    # Prepare records for upsert (no ID mapping; local_id auto-generates)
    records = []
    for _, row in source_df.iterrows():
        records.append({
            'student_name': row['student_name'],
            'punch_date': row['punch_date'],
            'punch_time': row['punch_time'],
            'weekday': row['weekday'],
            'pa': row['pa'],
            'stu_num': row['stu_num'],
            'updated_at': datetime.now()
        })
   
    if records:
        before_count = get_table_count('app.sportsatt_devicelog1part1')
        sql = text("""
        INSERT INTO app.sportsatt_devicelog1part1 (
          student_name, punch_date, punch_time, weekday, pa, stu_num, updated_at
        ) VALUES (
          :student_name, :punch_date, :punch_time, :weekday, :pa, :stu_num, :updated_at
        )
        ON CONFLICT (stu_num, punch_date, punch_time) DO UPDATE SET
          student_name = EXCLUDED.student_name,
          weekday = EXCLUDED.weekday,
          pa = EXCLUDED.pa,
          updated_at = EXCLUDED.updated_at
        """)
        try:
            with pg_engine.begin() as conn:
                total_affected = 0
                for chunk in [records[i:i+1000] for i in range(0, len(records), 1000)]:
                    result = conn.execute(sql, chunk)
                    total_affected += result.rowcount
            after_count = get_table_count('app.sportsatt_devicelog1part1')
            new_inserts = after_count - before_count
            updates = total_affected - new_inserts
            print(f"[{datetime.now().isoformat()}] Processed {len(records)} records for devicelog: {new_inserts} inserts, {updates} updates.")
            print(f"[{datetime.now().isoformat()}] Verified: devicelog table now has {after_count} total records.")
        except Exception as e:
            print(f"[{datetime.now().isoformat()}] Error during devicelog upsert: {e}")
   
    # Update last_synced to now
    update_last_synced('sportsatt_devicelog1part1', datetime.now())

def sync_schedule():
    """Incremental sync for SportsStudentScheduleandDate: Fetch only recent changes using date conversion"""
    print(f"[{datetime.now().isoformat()}] Starting schedule incremental sync...")
    
    last_synced = get_last_synced('sportsstudent_scheduleanddate')
    last_date_str = last_synced.strftime('%Y-%m-%d') if last_synced else '1900-01-01'
    
    # Fetch only recent from source using CONVERT for proper date comparison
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
    WHERE CONVERT(date, [Date], 105) >= CAST(? AS date) OR [Date] IS NULL
    ORDER BY CONVERT(date, [Date], 105)
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine, params=(last_date_str,))
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} new records from source schedule (since {last_date_str}).")
    print(f"[{datetime.now().isoformat()}] Unique (stu_num, date) in fetched records: {source_df.duplicated(subset=['stu_num', 'date']).sum() == 0 and len(source_df) or source_df.drop_duplicates(subset=['stu_num', 'date']).shape[0]}")
    
    if source_df.empty:
        update_last_synced('sportsstudent_scheduleanddate', datetime.now())
        return
    
    # Upsert new/updated records (skipping deletion detection for simplicity, assuming append/update only)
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
        before_count = get_table_count('app.sportsstudent_scheduleanddate')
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
                total_affected = 0
                for chunk in [records[i:i+1000] for i in range(0, len(records), 1000)]:
                    result = conn.execute(sql, chunk)
                    total_affected += result.rowcount
            after_count = get_table_count('app.sportsstudent_scheduleanddate')
            new_inserts = after_count - before_count
            updates = total_affected - new_inserts
            print(f"[{datetime.now().isoformat()}] Processed {len(records)} records: {new_inserts} inserts, {updates} updates.")
            print(f"[{datetime.now().isoformat()}] Verified: schedule table now has {after_count} total records.")
        except Exception as e:
            print(f"[{datetime.now().isoformat()}] Error during schedule upsert: {e}")
    
    # Update last_synced
    update_last_synced('sportsstudent_scheduleanddate', datetime.now())

def sync_job():
    """Main sync job: Run both syncs with timeout-aware lock"""
    lock = 'sportsSyncLock'
    lock_file = f'/tmp/{lock}.lock'
    
    if not acquire_lock(lock_file):
        print(f"[{datetime.now().isoformat()}] Lock active; skipping sync.")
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
    # Truncate tables to ensure full insert without conflicts from old data
    with pg_engine.begin() as conn:
        conn.execute(text("TRUNCATE TABLE app.sportsatt_devicelog1part1 RESTART IDENTITY"))
        conn.execute(text("TRUNCATE TABLE app.sportsstudent_scheduleanddate RESTART IDENTITY"))
        print(f"[{datetime.now().isoformat()}] Truncated both tables for full sync (IDENTITY restarted).")
    # Temporarily set last_synced to 1900 for full fetch
    with pg_engine.begin() as conn:
        conn.execute(text("UPDATE app.sync_metadata SET last_synced = '1900-01-01'"))
    sync_job()
    print("Initial full sync complete.")

# Schedule every 10 seconds; run initial sync first
schedule.every(10).seconds.do(sync_job)

print("Starting sports data sync server...")
initial_full_sync()

while running:
    schedule.run_pending()
    time.sleep(1)

mssql_engine.dispose()
pg_engine.dispose()
print(f"[{datetime.now().isoformat()}] Shutdown complete.")