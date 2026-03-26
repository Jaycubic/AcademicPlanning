#!/usr/bin/env python3
"""
check_essl_punches.py
---------------------
Diagnostic script: Checks ESSL (MSSQL) directly for punch records on
23-Mar-2026 and 25-Mar-2026 for all students enrolled in
SPFB104-PUTERM4D-2025/26S2-Football (sourced from our PostgreSQL schedule table).

Usage:
    python server/check_essl_punches.py

Outputs:
    - Summary table: which students have punches on each date
    - Raw punch records found (if any)
    - Students with NO punches on either date
"""

import sqlalchemy
import pandas as pd
import os
from sqlalchemy import text
from dotenv import load_dotenv

load_dotenv()

# ── Connection: ESSL MSSQL ─────────────────────────────────────────────────
mssql_url = (
    "mssql+pyodbc://essl:essl@192.168.3.22:1433/etimetracklite1?"
    "driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes"
)
mssql_engine = sqlalchemy.create_engine(mssql_url)

# ── Connection: PostgreSQL ─────────────────────────────────────────────────
pg_url = (
    f"postgresql://{os.getenv('DBP_USER')}:{os.getenv('DBP_PASSWORD')}"
    f"@{os.getenv('DBP_HOST')}:{os.getenv('DBP_PORT')}/{os.getenv('DBP_NAME')}"
)
pg_engine = sqlalchemy.create_engine(pg_url)

TARGET_COURSE  = 'SPFB104-PUTERM4D-2025/26S2-Football'
CHECK_DATES    = ['23-03-2026', '25-03-2026']   # DD-MM-YYYY as stored in ESSL
CHECK_DATES_ISO = ['2026-03-23', '2026-03-25']  # ISO for PostgreSQL queries

# ─────────────────────────────────────────────────────────────────────────────

def separator(title=''):
    print('\n' + '=' * 70)
    if title:
        print(f'  {title}')
        print('=' * 70)

# ── Step 1: Get enrolled students from PostgreSQL schedule ─────────────────
separator('STEP 1 — Enrolled students in target course (from PostgreSQL)')

with pg_engine.connect() as conn:
    enrolled_df = pd.read_sql(text("""
        SELECT DISTINCT stu_num, student_name
        FROM app.sportsstudent_scheduleanddate
        WHERE sports_course = :course
        ORDER BY stu_num
    """), conn, params={'course': TARGET_COURSE})

print(f"Found {len(enrolled_df)} enrolled students in: {TARGET_COURSE}")
print(enrolled_df.to_string(index=False))

if enrolled_df.empty:
    print("No students found — cannot proceed. Check the course name spelling.")
    exit(1)

enrolled_stus = [str(s) for s in enrolled_df['stu_num'].tolist()]

# ── Step 2: Check ESSL directly for punches on the two dates ─────────────
separator('STEP 2 — Raw punches in ESSL for 23-Mar-2026 and 25-Mar-2026')

# ESSL stores PunchDate in DD-MM-YYYY format (style 105 in CONVERT)
placeholders = ','.join(['?' for _ in CHECK_DATES])
essl_query = f"""
SELECT
    [StuNum]       AS stu_num,
    [StudentName]  AS student_name,
    [PunchDate]    AS punch_date,
    [PunchTime]    AS punch_time,
    [PA]           AS pa,
    [WeekDay]      AS weekday
FROM [dbo].[SportsAtt_DeviceLog1Part1]
WHERE [PunchDate] IN ({placeholders})
ORDER BY [PunchDate], [PunchTime], [StuNum]
"""

try:
    essl_df = pd.read_sql_query(essl_query, mssql_engine, params=tuple(CHECK_DATES))
    print(f"Total raw punch rows in ESSL for these two dates: {len(essl_df)}")

    if essl_df.empty:
        print("\n>>> ESSL has ZERO records for 23-Mar-2026 AND 25-Mar-2026.")
        print("    This means the punching device did NOT record any attendance")
        print("    on those days — the data does not exist in the source system.")
    else:
        print(essl_df.to_string(index=False))
except Exception as e:
    print(f"ERROR connecting to ESSL: {e}")
    exit(1)

# ── Step 3: Filter to only the enrolled students ───────────────────────────
separator('STEP 3 — Punch records filtered to enrolled SPFB104-PUTERM4D students')

if not essl_df.empty:
    essl_df['stu_num'] = essl_df['stu_num'].astype(str)
    filtered_df = essl_df[essl_df['stu_num'].isin(enrolled_stus)]
    print(f"Punch rows belonging to enrolled students: {len(filtered_df)}")
    if filtered_df.empty:
        print("\n>>> None of the enrolled students have punches in ESSL for these dates.")
    else:
        print(filtered_df.to_string(index=False))
else:
    filtered_df = pd.DataFrame()
    print("No ESSL data to filter.")

# ── Step 4: Per-student summary ────────────────────────────────────────────
separator('STEP 4 — Per-student punch summary')

summary_rows = []
for _, row in enrolled_df.iterrows():
    sid = str(row['stu_num'])
    name = row['student_name']
    has_23 = 0
    has_25 = 0
    if not filtered_df.empty:
        stu_punches = filtered_df[filtered_df['stu_num'] == sid]
        has_23 = int(stu_punches['punch_date'].isin(['23-03-2026']).any())
        has_25 = int(stu_punches['punch_date'].isin(['25-03-2026']).any())
    summary_rows.append({
        'stu_num': sid,
        'student_name': name,
        'punch_23_mar': '✅' if has_23 else '❌',
        'punch_25_mar': '✅' if has_25 else '❌',
    })

summary_df = pd.DataFrame(summary_rows)
print(summary_df.to_string(index=False))

# ── Step 5: Check if dates exist for ANY student in ESSL ─────────────────
separator('STEP 5 — Do these dates exist at ALL in ESSL? (any student)')

date_check_query = """
SELECT
    [PunchDate] AS punch_date,
    COUNT(*) AS total_punches,
    COUNT(DISTINCT [StuNum]) AS unique_students
FROM [dbo].[SportsAtt_DeviceLog1Part1]
WHERE [PunchDate] IN (?, ?)
GROUP BY [PunchDate]
"""
try:
    date_summary = pd.read_sql_query(
        date_check_query, mssql_engine, params=tuple(CHECK_DATES)
    )
    if date_summary.empty:
        print("\n>>> CONFIRMED: 23-03-2026 and 25-03-2026 have ZERO records in ESSL")
        print("    for ALL students (not just SPFB104). The device did not punch on those days.")
    else:
        print(date_summary.to_string(index=False))
except Exception as e:
    print(f"ERROR: {e}")

# ── Step 6: Show most recent dates available in ESSL ──────────────────────
separator('STEP 6 — Most recent 10 distinct punch dates in ESSL')

recent_query = """
SELECT TOP 10
    [PunchDate] AS punch_date,
    COUNT(*) AS total_punches
FROM [dbo].[SportsAtt_DeviceLog1Part1]
GROUP BY [PunchDate]
ORDER BY CONVERT(date, [PunchDate], 105) DESC
"""
try:
    recent_df = pd.read_sql_query(recent_query, mssql_engine)
    print(recent_df.to_string(index=False))
except Exception as e:
    print(f"ERROR: {e}")

print('\n' + '=' * 70)
print('  DIAGNOSTIC COMPLETE')
print('=' * 70)
mssql_engine.dispose()
pg_engine.dispose()
