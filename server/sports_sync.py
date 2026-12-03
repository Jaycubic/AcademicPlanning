# server/sports_sync.py
#!/usr/bin/env python3
import pandas as pd
import sqlalchemy
import schedule
import time
import os
import sys
import traceback
from datetime import datetime, timedelta
from sqlalchemy import text
import signal
import smtplib
import ssl
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import pytz
from dotenv import load_dotenv
from attendance_notify import notify_attendance_sync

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
MAX_SYNC_RETRIES = 3  # Number of retry attempts before restarting
RETRY_BASE_WAIT = 5  # Base wait in seconds (5s, 15s, 45s with 3x backoff)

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

def init_devicelog_constraints():
    """
    Ensures a UNIQUE constraint exists on (stu_num, punch_date, punch_time) for
    the devicelog table. This is required for the backfill upsert (ON CONFLICT) to
    work safely. Safe to call on every startup — does nothing if already exists.
    """
    sql = text("""
    DO $$
    BEGIN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = 'app'
              AND t.relname = 'sportsatt_devicelog1part1'
              AND c.conname = 'uq_devicelog_stu_date_time'
        ) THEN
            ALTER TABLE app.sportsatt_devicelog1part1
            ADD CONSTRAINT uq_devicelog_stu_date_time
            UNIQUE (stu_num, punch_date, punch_time);
            RAISE NOTICE 'Created unique constraint uq_devicelog_stu_date_time';
        END IF;
    END
    $$;
    """)
    with pg_engine.begin() as conn:
        conn.execute(sql)
    print(f"[{datetime.now().isoformat()}] Verified unique constraint on devicelog (stu_num, punch_date, punch_time).")

init_metadata_table()
init_devicelog_constraints()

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

def send_alert_email(subject, body, html=False):
    """Sends an alert email using credentials from .env"""
    sender_email = os.getenv('EMAIL_USER')
    sender_password = os.getenv('EMAIL_PASS')
    receiver_email = "student.awards@flame.edu.in"

    if not sender_email or not sender_password:
        print(f"[{datetime.now().isoformat()}] SMTP credentials missing in .env. Skipping email.")
        return

    msg = MIMEMultipart()
    msg['From'] = f"FLAME POAMS <{sender_email}>"
    msg['To'] = receiver_email
    msg['Subject'] = subject
    content_type = 'html' if html else 'plain'
    msg.attach(MIMEText(body, content_type))

    try:
        with smtplib.SMTP('smtp.gmail.com', 587) as server:
            server.starttls(context=ssl.create_default_context())  # verifies certificate and host name
            server.login(sender_email, sender_password)
            server.send_message(msg)
        print(f"[{datetime.now().isoformat()}] Alert email sent to {receiver_email}: {subject}")
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Failed to send email: {e}")

def build_error_email_body(sync_name, error, attempt, max_retries, will_restart):
    """Builds an HTML email body for sync error alerts"""
    kolkata = pytz.timezone('Asia/Kolkata')
    now = datetime.now(kolkata).strftime('%Y-%m-%d %H:%M:%S IST')
    tb = traceback.format_exc()
    restart_msg = (
        '<span style="color:red;font-weight:bold">Script will auto-restart now.</span>'
        if will_restart else
        f'Will retry (attempt {attempt}/{max_retries}).'
    )
    return f"""
    <h2>Sports Sync Error Alert</h2>
    <p><strong>Sync Function:</strong> {sync_name}</p>
    <p><strong>Time:</strong> {now}</p>
    <p><strong>Attempt:</strong> {attempt} / {max_retries}</p>
    <p><strong>Action:</strong> {restart_msg}</p>
    <h3>Error</h3>
    <pre style="background:#f4f4f4;padding:10px;border-radius:5px">{error}</pre>
    <h3>Traceback</h3>
    <pre style="background:#f4f4f4;padding:10px;border-radius:5px">{tb}</pre>
    <p>Regards,<br/>Sports Sync Server</p>
    """

def restart_script():
    """Cleans up resources and restarts the script in-place via os.execv"""
    print(f"[{datetime.now().isoformat()}] Restarting sports_sync.py...")
    # Release any held lock
    lock_file = '/tmp/sportsSyncLock.lock'
    if os.path.exists(lock_file):
        os.remove(lock_file)
        print(f"[{datetime.now().isoformat()}] Released lock before restart.")
    # Dispose DB engines
    try:
        mssql_engine.dispose()
        pg_engine.dispose()
    except Exception:
        pass
    # Replace current process with a fresh instance
    os.execv(sys.executable, [sys.executable] + sys.argv)

def sync_with_retry(sync_fn, name):
    """Runs a sync function with retry + exponential backoff. Returns True on success."""
    for attempt in range(1, MAX_SYNC_RETRIES + 1):
        try:
            sync_fn()
            return True
        except Exception as e:
            is_last = attempt == MAX_SYNC_RETRIES
            wait = RETRY_BASE_WAIT * (3 ** (attempt - 1))  # 5s, 15s, 45s
            print(f"[{datetime.now().isoformat()}] Attempt {attempt}/{MAX_SYNC_RETRIES} for {name} FAILED: {e}")

            if is_last:
                # All retries exhausted — send alert and signal restart
                body = build_error_email_body(name, str(e), attempt, MAX_SYNC_RETRIES, will_restart=True)
                send_alert_email(f"CRITICAL: Sports Sync '{name}' failed after {MAX_SYNC_RETRIES} retries", body, html=True)
                return False
            else:
                print(f"[{datetime.now().isoformat()}] Retrying {name} in {wait}s...")
                time.sleep(wait)
    return False

def check_no_punches():
    """Checks if any new punches were received today. Skips on Sundays."""
    kolkata = pytz.timezone('Asia/Kolkata')
    now = datetime.now(kolkata)
   
    # Skip if today is Sunday (0=Monday, 6=Sunday)
    if now.weekday() == 6:
        print(f"[{now.isoformat()}] Today is Sunday. Skipping punch check.")
        return

    today_str = now.strftime('%Y-%m-%d')
    print(f"[{now.isoformat()}] Checking if any punches received for {today_str}...")

    # Query for punches recorded today
    query = text("""
        SELECT COUNT(*)
        FROM app.sportsatt_devicelog1part1
        WHERE punch_date = :today
    """)
   
    try:
        with pg_engine.connect() as conn:
            count = conn.execute(query, {'today': today_str}).scalar()
            print(f"[{now.isoformat()}] Found {count} punches for today.")
           
            if count == 0:
                subject = f"ALERT: No Sports Punches Received Today ({today_str})"
                body = (
                    f"Hi,\n\n"
                    f"This is an automated alert from the Sports Sync script.\n\n"
                    f"As of {now.strftime('%H:%M:%S')}, no NEW punches have been "
                    f"received for today ({today_str}).\n\n"
                    f"Please check if the ESSL database is updating correctly or if "
                    f"there is an issue with the sync process.\n\n"
                    f"Regards,\n"
                    f"Sports Sync Server"
                )
                send_alert_email(subject, body)
    except Exception as e:
        print(f"[{now.isoformat()}] Error during daily punch check: {e}")

def sync_devicelog():
    """Append-only sync for SportsAtt_DeviceLog1Part1: Fetch recent punches and append"""
    print(f"[{datetime.now().isoformat()}] Starting devicelog append sync...")
   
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
    WHERE (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END) >= CAST(? AS date)
    ORDER BY (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END), [PunchTime]
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine, params=(last_date_str,))
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} new records from source devicelog (since {last_date_str}).")
    print(f"[{datetime.now().isoformat()}] Unique (stu_num, punch_date) in fetched records: {len(source_df.drop_duplicates(subset=['stu_num', 'punch_date']))}")
   
    if source_df.empty:
        update_last_synced('sportsatt_devicelog1part1', datetime.now())
        return
   
    # Check for existing records to avoid duplicates (using stu_num, punch_date, punch_time as key)
    print(f"[{datetime.now().isoformat()}] Checking for existing records to avoid duplicates...")
    existing_sql = text("SELECT stu_num, punch_date, punch_time FROM app.sportsatt_devicelog1part1")
    existing_df = pd.read_sql(existing_sql, pg_engine)
    if not existing_df.empty:
        existing_keys = set(zip(existing_df['stu_num'], existing_df['punch_date'], existing_df['punch_time']))
    else:
        existing_keys = set()
   
    # Filter to new records
    new_records = []
    for _, row in source_df.iterrows():
        key = (str(row['stu_num']), row['punch_date'], row['punch_time'])
        if key not in existing_keys:
            new_records.append({
                'student_name': row['student_name'],
                'punch_date': row['punch_date'],
                'punch_time': row['punch_time'],
                'weekday': row['weekday'],
                'pa': row['pa'],
                'stu_num': str(row['stu_num']),
                'updated_at': datetime.now()
            })
   
    print(f"[{datetime.now().isoformat()}] Filtered to {len(new_records)} new records (from {len(source_df)} fetched).")
   
    if new_records:
        before_count = get_table_count('app.sportsatt_devicelog1part1')
        sql = text("""
        INSERT INTO app.sportsatt_devicelog1part1 (
          student_name, punch_date, punch_time, weekday, pa, stu_num, updated_at
        ) VALUES (
          :student_name, :punch_date, :punch_time, :weekday, :pa, :stu_num, :updated_at
        )
        """)
        try:
            with pg_engine.begin() as conn:
                total_affected = 0
                for chunk in [new_records[i:i+1000] for i in range(0, len(new_records), 1000)]:
                    result = conn.execute(sql, chunk)
                    total_affected += result.rowcount
            after_count = get_table_count('app.sportsatt_devicelog1part1')
            new_inserts = after_count - before_count
            updates = total_affected - new_inserts
            print(f"[{datetime.now().isoformat()}] Processed {len(new_records)} records for devicelog: {new_inserts} inserts, {updates} updates.")
            print(f"[{datetime.now().isoformat()}] Verified: devicelog table now has {after_count} total records.")
            notify_attendance_sync()   # worker rebuilds attendance now, not at its next cron tick
        except Exception as e:
            print(f"[{datetime.now().isoformat()}] Error during devicelog insert: {e}")
            raise  # Re-raise so sync_with_retry can catch and retry
   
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
      [SportCourse] AS sports_course,
      [StuNum] AS stu_num,
      [StudentName] AS student_name,
      [Day] AS day,
      [Date] AS date,
      [Term] AS term,
      [TimeSlot] AS time_slot
    FROM [dbo].[SportsStudentScheduleandDate]
    WHERE (CASE WHEN LEN([Date])=10 AND ISDATE(SUBSTRING([Date],7,4)+SUBSTRING([Date],4,2)+SUBSTRING([Date],1,2))=1 THEN CONVERT(date, SUBSTRING([Date],7,4)+SUBSTRING([Date],4,2)+SUBSTRING([Date],1,2), 112) END) >= CAST(? AS date) OR [Date] IS NULL
    ORDER BY (CASE WHEN LEN([Date])=10 AND ISDATE(SUBSTRING([Date],7,4)+SUBSTRING([Date],4,2)+SUBSTRING([Date],1,2))=1 THEN CONVERT(date, SUBSTRING([Date],7,4)+SUBSTRING([Date],4,2)+SUBSTRING([Date],1,2), 112) END)
    """
    source_df = pd.read_sql_query(qry_source, mssql_engine, params=(last_date_str,))
    print(f"[{datetime.now().isoformat()}] Fetched {len(source_df)} new records from source schedule (since {last_date_str}).")
    print(f"[{datetime.now().isoformat()}] Unique (stu_num, date) in fetched records: {len(source_df.drop_duplicates(subset=['stu_num', 'date']))}")
    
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
            raise  # Re-raise so sync_with_retry can catch and retry
    
    # Update last_synced only on success
    update_last_synced('sportsstudent_scheduleanddate', datetime.now())

def sync_backfill():
    """
    Intelligent backfill sync for devicelog — runs daily at 2 AM IST.

    Strategy:
      1. Ask MSSQL: which distinct punch dates exist in the last 60 days?
      2. Ask PostgreSQL: which of those dates do we already have records for?
      3. Only fetch + upsert records for truly MISSING dates.
         Dates already present in PG are untouched — no redundant work.
      4. Uses ON CONFLICT (stu_num, punch_date, punch_time) DO UPDATE so
         it is safe to re-run at any time without creating duplicates.

    Note: Requires the unique constraint uq_devicelog_stu_date_time which is
    created automatically by init_devicelog_constraints() on startup.
    """
    kolkata = pytz.timezone('Asia/Kolkata')
    now = datetime.now(kolkata)
    backfill_from = (now - timedelta(days=60)).strftime('%Y-%m-%d')
    today_str = now.strftime('%Y-%m-%d')

    print(f"[{datetime.now().isoformat()}] Starting backfill sync | window: {backfill_from} → {today_str}")

    # ── Step 1: Get all distinct punch dates available in MSSQL for the window ──
    mssql_dates_sql = """
    SELECT DISTINCT (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END) AS punch_date
    FROM [dbo].[SportsAtt_DeviceLog1Part1]
    WHERE (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END) >= CAST(? AS date)
      AND (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END) <= CAST(? AS date)
    """
    mssql_dates_df = pd.read_sql_query(
        mssql_dates_sql, mssql_engine, params=(backfill_from, today_str)
    )

    if mssql_dates_df.empty:
        print(f"[{datetime.now().isoformat()}] Backfill: MSSQL has no records in the 60-day window. Nothing to do.")
        return

    # Normalise to YYYY-MM-DD strings regardless of what pandas returns
    mssql_dates = set()
    for d in mssql_dates_df['punch_date']:
        if pd.notna(d):
            mssql_dates.add(d.strftime('%Y-%m-%d') if hasattr(d, 'strftime') else str(d)[:10])

    print(f"[{datetime.now().isoformat()}] Backfill: MSSQL has {len(mssql_dates)} distinct date(s) in window.")

    # ── Step 2: Get dates already present in PostgreSQL for the same window ──
    with pg_engine.connect() as conn:
        result = conn.execute(text("""
            SELECT DISTINCT punch_date::text
            FROM app.sportsatt_devicelog1part1
            WHERE punch_date >= :from_date
              AND punch_date <= :to_date
        """), {'from_date': backfill_from, 'to_date': today_str})
        pg_dates = set(row[0][:10] for row in result)

    print(f"[{datetime.now().isoformat()}] Backfill: PostgreSQL already has {len(pg_dates)} distinct date(s) in window.")

    # ── Step 3: Identify truly missing dates ──
    missing_dates = mssql_dates - pg_dates

    if not missing_dates:
        print(f"[{datetime.now().isoformat()}] Backfill: No missing dates found — all good. Skipping.")
        return

    print(f"[{datetime.now().isoformat()}] Backfill: {len(missing_dates)} missing date(s) detected: {sorted(missing_dates)}")

    # ── Step 4: Fetch records for ONLY the missing dates from MSSQL ──
    placeholders = ','.join(['?' for _ in missing_dates])
    qry_source = f"""
    SELECT
      [StudentName] AS student_name,
      [PunchDate]   AS punch_date,
      [PunchTime]   AS punch_time,
      [WeekDay]     AS weekday,
      [PA]          AS pa,
      [StuNum]      AS stu_num
    FROM [dbo].[SportsAtt_DeviceLog1Part1]
    WHERE (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END) IN ({placeholders})
    ORDER BY (CASE WHEN LEN([PunchDate])=10 AND ISDATE(SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2))=1 THEN CONVERT(date, SUBSTRING([PunchDate],7,4)+SUBSTRING([PunchDate],4,2)+SUBSTRING([PunchDate],1,2), 112) END), [PunchTime]
    """
    source_df = pd.read_sql_query(
        qry_source, mssql_engine, params=tuple(sorted(missing_dates))
    )

    if source_df.empty:
        print(f"[{datetime.now().isoformat()}] Backfill: Fetched 0 records for missing dates — nothing to insert.")
        return

    print(f"[{datetime.now().isoformat()}] Backfill: Fetched {len(source_df)} record(s) across {len(missing_dates)} missing date(s).")

    # ── Step 5: Upsert — safe to re-run, never creates duplicates ──
    records = [
        {
            'student_name': row['student_name'],
            'punch_date':   row['punch_date'],
            'punch_time':   row['punch_time'],
            'weekday':      row['weekday'],
            'pa':           row['pa'],
            'stu_num':      str(row['stu_num']),
            'updated_at':   datetime.now()
        }
        for _, row in source_df.iterrows()
    ]

    upsert_sql = text("""
    INSERT INTO app.sportsatt_devicelog1part1 (
      student_name, punch_date, punch_time, weekday, pa, stu_num, updated_at
    ) VALUES (
      :student_name, :punch_date, :punch_time, :weekday, :pa, :stu_num, :updated_at
    )
    ON CONFLICT (stu_num, punch_date, punch_time) DO UPDATE SET
      student_name = EXCLUDED.student_name,
      weekday      = EXCLUDED.weekday,
      pa           = EXCLUDED.pa,
      updated_at   = EXCLUDED.updated_at
    """)

    try:
        before_count = get_table_count('app.sportsatt_devicelog1part1')
        with pg_engine.begin() as conn:
            total_affected = 0
            for chunk in [records[i:i+1000] for i in range(0, len(records), 1000)]:
                result = conn.execute(upsert_sql, chunk)
                total_affected += result.rowcount
        after_count = get_table_count('app.sportsatt_devicelog1part1')
        new_inserts = after_count - before_count
        updated = total_affected - new_inserts
        print(
            f"[{datetime.now().isoformat()}] Backfill complete: "
            f"{new_inserts} new record(s) inserted, {updated} updated "
            f"across {len(missing_dates)} date(s)."
        )
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Backfill upsert error: {e}")
        raise

def sync_job():
    """Main sync job: Run both syncs with retry logic and auto-restart on critical failure"""
    lock = 'sportsSyncLock'
    lock_file = f'/tmp/{lock}.lock'
    
    if not acquire_lock(lock_file):
        print(f"[{datetime.now().isoformat()}] Lock active; skipping sync.")
        return
    
    try:
        dl_ok = sync_with_retry(sync_devicelog, 'devicelog')
        sc_ok = sync_with_retry(sync_schedule, 'schedule')

        if not dl_ok or not sc_ok:
            failed = []
            if not dl_ok:
                failed.append('devicelog')
            if not sc_ok:
                failed.append('schedule')
            print(f"[{datetime.now().isoformat()}] Critical failure in: {', '.join(failed)}. Restarting...")
            release_lock(lock_file)
            restart_script()
    except Exception as e:
        print(f"[{datetime.now().isoformat()}] Unexpected error in sync_job: {e}")
        body = build_error_email_body('sync_job', str(e), 1, 1, will_restart=True)
        send_alert_email('CRITICAL: Unexpected sync_job failure — restarting', body, html=True)
        release_lock(lock_file)
        restart_script()
    finally:
        release_lock(lock_file)

def backfill_job():
    """
    Wrapper for sync_backfill with retry logic.
    Runs at 2 AM IST via scheduler.
    NOTE: The scheduler fires based on server wall-clock time.
          Ensure the server timezone is Asia/Kolkata (IST), or adjust
          the scheduled time below to match your server's UTC offset.
    """
    print(f"[{datetime.now().isoformat()}] Backfill job triggered.")
    ok = sync_with_retry(sync_backfill, 'backfill')
    if not ok:
        print(f"[{datetime.now().isoformat()}] Backfill job failed after retries. Will try again tomorrow.")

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

# ── Schedules ────────────────────────────────────────────────────────────────
# Main incremental sync — every 10 seconds
schedule.every(10).seconds.do(sync_job)

# Missed punch check — Monday–Saturday at 10:30 AM and 3:30 PM (server wall-clock)
schedule.every().day.at("10:30").do(check_no_punches)
schedule.every().day.at("15:30").do(check_no_punches)

# Intelligent backfill — daily at 2:00 AM (server wall-clock / IST)
schedule.every().day.at("02:00").do(backfill_job)
# ─────────────────────────────────────────────────────────────────────────────

print("Starting sports data sync server...")
try:
    initial_full_sync()
except Exception as e:
    print(f"[{datetime.now().isoformat()}] Initial full sync failed: {e}")
    body = build_error_email_body('initial_full_sync', str(e), 1, 1, will_restart=True)
    send_alert_email('CRITICAL: Initial full sync failed — restarting', body, html=True)
    restart_script()

try:
    while running:
        schedule.run_pending()
        time.sleep(1)
except Exception as e:
    print(f"[{datetime.now().isoformat()}] Unhandled exception in main loop: {e}")
    body = build_error_email_body('main_loop', str(e), 1, 1, will_restart=True)
    send_alert_email('CRASH: Sports Sync unhandled exception — restarting', body, html=True)
    restart_script()

mssql_engine.dispose()
pg_engine.dispose()
print(f"[{datetime.now().isoformat()}] Shutdown complete.")