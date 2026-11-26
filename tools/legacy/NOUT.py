#!/usr/bin/env python3
"""
nout_server.py

Continuous server + scheduler for nightly CSV import.
- Exposes a Flask status endpoint on port 8050.
- Background worker sleeps until the Asia/Kolkata window 23:00-23:10, stays active there,
  checks frequently for the latest matching email, downloads CSV, writes rows.
- Sends SMTP alert to ALERT_TO on errors or if no new email arrives by end of window.
- Additional monitor thread runs every 10-30 minutes to verify and insert missing records from yesterday and today.

Run:
  ENV_PATH=".env" DEBUG=1 python3 nout_server.py
Or under pm2:
  pm2 start nout_server.py --interpreter python3 --name nout --env production
"""
import os
import base64
import io
import re
import sys
import smtplib
import threading
import time
from email.message import EmailMessage
from datetime import datetime, timedelta, timezone
from urllib.parse import quote_plus

import pandas as pd
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.exc import SQLAlchemyError, IntegrityError

# Try zoneinfo for proper tz handling
try:
    from zoneinfo import ZoneInfo
    KOLKATA_TZ = ZoneInfo("Asia/Kolkata")
except Exception:
    # fallback to fixed offset +05:30
    from datetime import timedelta as __td
    class SimpleTZ(timezone):
        def __init__(self):
            super().__init__(__td(hours=5, minutes=30))
    KOLKATA_TZ = SimpleTZ()

# load .env (ENV_PATH optional)
env_path = os.getenv("ENV_PATH", ".env")
load_dotenv(env_path)

# ---- config from env ----
DATABASE_URL = os.getenv("DATABASE_URL")
DB_DIALECT = os.getenv("DB_DIALECT", "mysql")
DB_USER = os.getenv("DB_USER")
DB_PASS = os.getenv("DB_PASS") or os.getenv("DB_PASSWORD")
DB_HOST = os.getenv("DB_HOST")
DB_PORT = os.getenv("DB_PORT")
DB_NAME = os.getenv("DB_NAME")

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")

SEARCH_SUBJECT = os.getenv("SEARCH_SUBJECT", "Report results (Night-out request today)")
SEARCH_FROM = os.getenv("SEARCH_FROM", "salesforce.admin@flame.edu.in")
TABLE_NAME = os.getenv("TABLE_NAME")  # nightout_report
GMAIL_USER_EMAIL = os.getenv("GMAIL_USER_EMAIL")

USER_TABLE = os.getenv("USER_TABLE")         # explicit table name (e.g. Users)
USER_ID_COL = os.getenv("USER_ID_COL", "id")
USER_EMAIL_COL = os.getenv("USER_EMAIL_COL", "email")
DEBUG = os.getenv("DEBUG", "0") == "1"

# new: which column stores the return date (default 'Return Date')
RETURN_DATE_COL = os.getenv("RETURN_DATE_COL", "Return Date")
# new: which column stores the departure date (default 'Departure Date')
DEPARTURE_DATE_COL = os.getenv("DEPARTURE_DATE_COL", "Departure Date")
# new: number of days to keep relative to today (default 1 => keep >= today - 1 day)
KEEP_DAYS = int(os.getenv("KEEP_DAYS", "1"))

# The column that must contain only digits (e.g. student numbers).
# Set STUDENT_NUMBER_COL="" in .env to disable this validation entirely.
STUDENT_NUMBER_COL = os.getenv("STUDENT_NUMBER_COL", "CVUE Student Number")

# smtp
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", 587))
EMAIL_USER = os.getenv("EMAIL_USER")
EMAIL_PASS = os.getenv("EMAIL_PASS")
ALERT_TO = os.getenv("ALERT_TO", "student.awards@flame.edu.in")
UPSERT_ERROR_EMAIL = os.getenv("UPSERT_ERROR_EMAIL", "jofrey.joseph@flame.edu.in")

# behavior tuning
ALLOWED_LAG_SECONDS = int(os.getenv("ALLOWED_LAG_SECONDS", 48 * 60 * 60))  # 48 hours
WINDOW_START = (23, 0)
WINDOW_END = (23, 15)
POLL_INTERVAL = int(os.getenv("POLL_INTERVAL", 20))  # seconds during window
STATUS_PORT = int(os.getenv("STATUS_PORT", 8050))
BACKFILL_DAYS = int(os.getenv("BACKFILL_DAYS", 3))  # number of past days to check on startup
MAX_RETRIES = int(os.getenv("MAX_RETRIES", 3))
RETRY_BACKOFF_BASE = int(os.getenv("RETRY_BACKOFF_BASE", 30))  # seconds

# global status (thread safe simple vars)
status_lock = threading.Lock()
status = {
    "last_run": None,
    "last_message_id": None,
    "last_internal_date": None,
    "last_status": "idle",
    "last_error": None,
    "running": False,
    "backfill_results": None
}

app = Flask(__name__)

def make_engine():
    if DATABASE_URL:
        return create_engine(DATABASE_URL)
    if not (DB_USER and DB_PASS is not None and DB_HOST and DB_PORT and DB_NAME):
        raise RuntimeError("Database connection info not provided. Set DATABASE_URL or DB_USER/DB_PASS/DB_HOST/DB_PORT/DB_NAME")
    dialect = DB_DIALECT.lower()
    if dialect.startswith("postgres"):
        url = f"postgresql+psycopg2://{DB_USER}:{quote_plus(DB_PASS)}@{DB_HOST}:{DB_PORT}/{DB_NAME}"
    elif dialect.startswith("mysql"):
        url = f"mysql+pymysql://{DB_USER}:{quote_plus(DB_PASS)}@{DB_HOST}:{DB_PORT}/{DB_NAME}"
    elif dialect == "sqlite":
        url = f"sqlite:///{DB_NAME}"
    else:
        raise RuntimeError("Unsupported DB_DIALECT. Use 'postgresql' or 'mysql' or 'sqlite'.")
    return create_engine(url, pool_pre_ping=True)

def send_alert_email(subject: str, body: str, recipient: str = None):
    to_addr = recipient or ALERT_TO
    if not EMAIL_USER or not EMAIL_PASS or not to_addr:
        if DEBUG:
            print("Alert email not configured; not sending alert.")
        return
    try:
        msg = EmailMessage()
        msg["From"] = EMAIL_USER
        msg["To"] = to_addr
        msg["Subject"] = subject
        msg.set_content(body)
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30) as s:
            s.ehlo()
            s.starttls()
            s.login(EMAIL_USER, EMAIL_PASS)
            s.send_message(msg)
        if DEBUG:
            print("Alert sent:", subject)
    except Exception as e:
        print("Failed to send alert email:", e)
        if DEBUG:
            import traceback; traceback.print_exc()

def send_upsert_error_email(error_msg: str, context: str = ""):
    """Send SQL/upsert error details specifically to UPSERT_ERROR_EMAIL."""
    subject = "NOUT SQL/Upsert Error Alert"
    body = f"A SQL/upsert error occurred in the NOUT nightout import script.\n\n"
    body += f"Time: {datetime.now().astimezone(KOLKATA_TZ).isoformat()}\n"
    if context:
        body += f"Context: {context}\n"
    body += f"\nError Details:\n{error_msg}\n"
    body += f"\nThe script will attempt to self-heal and retry.\n"
    send_alert_email(subject, body, recipient=UPSERT_ERROR_EMAIL)

# ---------------------------------------------------------------------------
# Row validation — filter out rows with non-numeric STUDENT_NUMBER_COL,
# fire ONE alert e-mail listing the bad rows, and return only clean rows.
#
# FIX 1: pandas reads integer columns that contain NaN as float64, turning
#         250172 into 250172.0.  We normalise whole-number floats back to
#         plain integer strings BEFORE running the regex so that valid student
#         numbers are never rejected by the script itself.  The normalised
#         value is also written back into the DataFrame so the DB receives
#         "250172", not "250172.0".
#
# FIX 2: Salesforce CSV exports include trailing footer/header artifact rows
#         (copyright notice, report title, blank rows, etc.) whose student-
#         number cell is blank/empty.  These are SILENTLY dropped — no alert
#         is sent — because they are expected noise, not data-quality issues.
#         An alert is only sent for rows that have a non-empty but still
#         non-numeric student number, which indicates a genuine data problem.
# ---------------------------------------------------------------------------
def validate_and_filter_df(df: pd.DataFrame, context: str = "") -> pd.DataFrame:
    """
    Validate the STUDENT_NUMBER_COL column (if present and configured).

    Rules:
      - If STUDENT_NUMBER_COL is empty/not configured, return df unchanged.
      - If the column is missing from the DataFrame, return df unchanged
        (the downstream upsert will surface any schema mismatch separately).
      - Whole-number floats produced by pandas (e.g. "250172.0") are
        normalised to plain integers ("250172") before validation so that
        valid student IDs are never incorrectly rejected.
      - Rows where the normalised value is blank/empty (NaN, whitespace-only)
        are SILENTLY dropped — these are Salesforce footer/header artifact
        rows and do not warrant an alert.
      - Rows where the normalised value is non-empty but still non-numeric
        (e.g. "ABC", "N/A") are dropped AND a single alert e-mail is sent
        listing every such row so they can be investigated manually.
      - The clean subset (with normalised IDs) is returned so the remaining
        valid rows are imported.

    Parameters
    ----------
    df : pd.DataFrame   The raw DataFrame parsed from the CSV attachment.
    context : str       Free-form label (e.g. "process_once", "backfill 2025-06-08")
                        included in the alert body for easier debugging.

    Returns
    -------
    pd.DataFrame  DataFrame containing only valid rows (may be empty).
    """
    if not STUDENT_NUMBER_COL or STUDENT_NUMBER_COL not in df.columns:
        # Validation disabled or column absent — nothing to do.
        return df

    # ------------------------------------------------------------------
    # NORMALISE: convert float-like whole numbers (e.g. 250172.0) that
    # pandas produces when a numeric column contains NaN entries into
    # plain integer strings ("250172").  NaN / truly-blank cells become
    # empty string "" so they are caught by the blank-row filter below
    # rather than the regex, keeping them out of the alert email.
    # ------------------------------------------------------------------
    def _normalise(val) -> str:
        """Return a normalised string representation of a student-number cell."""
        if pd.isna(val):
            return ""          # blank → silently dropped below
        s = str(val).strip()
        # If the string looks like a whole-number float (e.g. "250172.0"),
        # convert it to a plain integer string.
        try:
            f = float(s)
            if f == int(f) and not ("e" in s.lower()):  # guard scientific notation
                return str(int(f))
        except (ValueError, OverflowError):
            pass
        return s

    # Apply normalisation and write clean values back into a copy of the df
    # so the database receives "250172" instead of "250172.0".
    df = df.copy()
    col = df[STUDENT_NUMBER_COL].apply(_normalise)
    df[STUDENT_NUMBER_COL] = col

    # A valid student number must consist solely of one or more digits.
    valid_mask   = col.str.match(r"^\d+$", na=False)
    # Blank rows: empty string after normalisation (NaN, whitespace, footer rows).
    blank_mask   = col == ""
    # Truly invalid: non-empty AND non-numeric — real data-quality issues.
    bad_mask     = ~valid_mask & ~blank_mask

    all_invalid_df = df[~valid_mask]
    if all_invalid_df.empty:
        return df  # all rows are clean

    blank_count = int(blank_mask.sum())
    bad_count   = int(bad_mask.sum())
    valid_count = int(valid_mask.sum())

    if DEBUG:
        print(
            f"[validate_and_filter_df] {context}: "
            f"{blank_count} blank row(s) silently dropped, "
            f"{bad_count} truly-invalid row(s) found in '{STUDENT_NUMBER_COL}', "
            f"{valid_count} valid row(s) will be imported."
        )

    # Only alert when there are rows with a non-empty but non-numeric ID.
    if bad_count > 0:
        truly_invalid_df = df[bad_mask]
        sample = truly_invalid_df.head(50)
        try:
            sample_text = sample.to_string(index=False)
        except Exception:
            sample_text = str(truly_invalid_df[[STUDENT_NUMBER_COL]].head(50).values.tolist())

        subject = f"NOUT Validation Warning: {bad_count} invalid '{STUDENT_NUMBER_COL}' row(s) skipped"
        body = (
            f"During CSV import, {bad_count} row(s) were found with a non-numeric "
            f"'{STUDENT_NUMBER_COL}' value and were SKIPPED.\n\n"
            f"Time  : {datetime.now().astimezone(KOLKATA_TZ).isoformat()}\n"
            f"Context: {context or 'N/A'}\n"
            f"Valid rows imported: {valid_count}\n"
            f"Invalid rows skipped: {bad_count}"
            + (f" (plus {blank_count} blank/footer row(s) silently dropped)\n" if blank_count else "\n")
            + f"\n--- Invalid rows (first 50) ---\n"
            f"{sample_text}\n\n"
            f"Please review the source Salesforce report for data quality issues.\n"
        )

        # Fire the alert — failure to send must NOT block the import.
        try:
            send_alert_email(subject, body, recipient=UPSERT_ERROR_EMAIL)
        except Exception as email_exc:
            print(f"[validate_and_filter_df] Failed to send validation alert: {email_exc}")

    # Return only the clean rows (blank rows and truly-invalid rows both excluded).
    return df[valid_mask].reset_index(drop=True)


def row_to_dict(r):
    if r is None:
        return None
    try:
        mapping = getattr(r, "_mapping", None)
        if mapping is not None:
            return dict(mapping)
    except Exception:
        pass
    try:
        if isinstance(r, dict):
            return dict(r)
    except Exception:
        pass
    try:
        if hasattr(r, "keys"):
            return {k: r[k] for k in r.keys()}
    except Exception:
        pass
    try:
        return dict(list(r))
    except Exception:
        return None

def ensure_meta_table(engine):
    with engine.begin() as conn:
        dialect = engine.dialect.name
        if dialect.startswith("mysql") or dialect == "mariadb":
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS email_import_meta (
                  id INT PRIMARY KEY,
                  last_message_id VARCHAR(255),
                  last_internal_date BIGINT,
                  updated_at DATETIME
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
        elif dialect.startswith("postgresql"):
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS email_import_meta (
                  id integer PRIMARY KEY,
                  last_message_id varchar(255),
                  last_internal_date bigint,
                  updated_at timestamp without time zone
                );
            """))
        else:
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS email_import_meta (
                  id integer PRIMARY KEY,
                  last_message_id text,
                  last_internal_date integer,
                  updated_at text
                );
            """))
        r = conn.execute(text("SELECT id FROM email_import_meta WHERE id = 1")).fetchone()
        if not r:
            conn.execute(text("INSERT INTO email_import_meta (id, last_message_id, last_internal_date, updated_at) VALUES (1, NULL, NULL, NULL)"))

def read_meta(engine):
    try:
        with engine.connect() as conn:
            r = conn.execute(text("SELECT last_message_id, last_internal_date FROM email_import_meta WHERE id = 1 LIMIT 1")).fetchone()
            if not r:
                return None, None
            rd = row_to_dict(r)
            return rd.get("last_message_id"), rd.get("last_internal_date")
    except Exception:
        return None, None

def update_meta(engine, message_id, internal_date_ms):
    with engine.begin() as conn:
        now_str = datetime.now().astimezone(KOLKATA_TZ).strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(text("UPDATE email_import_meta SET last_message_id = :mid, last_internal_date = :idt, updated_at = :now WHERE id = 1"),
                     {"mid": message_id, "idt": int(internal_date_ms), "now": now_str})

def find_user_row_with_refresh_token(engine):
    inspector = inspect(engine)
    try:
        tables = inspector.get_table_names()
    except Exception as e:
        if DEBUG:
            print("Inspector error:", e)
        tables = []

    table_to_try = None
    if USER_TABLE:
        for t in tables:
            if t.lower() == USER_TABLE.lower():
                table_to_try = t
                break
    else:
        for prefer in ("Users", "users", "User", "user"):
            for t in tables:
                if t == prefer:
                    table_to_try = t
                    break
            if table_to_try:
                break
        if not table_to_try:
            for t in tables:
                try:
                    cols = [c["name"] for c in inspector.get_columns(t)]
                except Exception:
                    cols = []
                if any(rc in cols for rc in ("refresh_token", "refreshToken", "refreshtoken")):
                    table_to_try = t
                    break

    if not table_to_try:
        return None

    try:
        columns = [c["name"] for c in inspector.get_columns(table_to_try)]
    except Exception:
        columns = []

    refresh_col = next((c for c in ("refresh_token","refreshToken","refreshtoken","refresh_tokens") if c in columns), None)
    access_col = next((c for c in ("access_token","accessToken") if c in columns), None)
    expiry_col = next((c for c in ("expiry_date","expiryDate","expiry") if c in columns), None)
    email_col = USER_EMAIL_COL if USER_EMAIL_COL in columns else next((c for c in ("email","Email","user_email") if c in columns), None)
    id_col = USER_ID_COL if USER_ID_COL in columns else next((c for c in ("id","ID") if c in columns), None)

    if not refresh_col:
        return None

    with engine.connect() as conn:
        try:
            if GMAIL_USER_EMAIL and email_col:
                sql = text(f"SELECT {id_col or 'NULL'} as id, {email_col} as email, {refresh_col} as refresh_token, {access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date FROM `{table_to_try}` WHERE {email_col} = :em LIMIT 1")
                r = conn.execute(sql, {"em": GMAIL_USER_EMAIL}).fetchone()
                rd = row_to_dict(r)
                if rd:
                    return rd
            sql = text(f"SELECT {id_col or 'NULL'} as id, {email_col or 'NULL'} as email, {refresh_col} as refresh_token, {access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date FROM `{table_to_try}` WHERE {refresh_col} IS NOT NULL ORDER BY {id_col or refresh_col} DESC LIMIT 1")
            r = conn.execute(sql).fetchone()
            rd = row_to_dict(r)
            if rd:
                return rd
        except SQLAlchemyError as e:
            if DEBUG:
                print("SQL error checking user row:", e)
            return None
    return None

def find_latest_message_with_csv(service, user_id="me", subject=SEARCH_SUBJECT, from_addr=SEARCH_FROM):
    q = f'has:attachment subject:"{subject}"'
    if from_addr:
        q += f' from:{from_addr}'
    resp = service.users().messages().list(userId=user_id, q=q, maxResults=50).execute()
    msgs = resp.get("messages", [])
    if not msgs:
        return None, None
    best = None
    best_date = 0
    for m in msgs:
        msg = service.users().messages().get(userId=user_id, id=m["id"], format="metadata", metadataHeaders=[]).execute()
        internalDate = int(msg.get("internalDate", 0))
        if internalDate > best_date:
            best = m["id"]
            best_date = internalDate
    return best, best_date

def find_latest_message_for_date(service, check_date, user_id="me", subject=SEARCH_SUBJECT, from_addr=SEARCH_FROM):
    date_str = check_date.strftime("%Y-%m-%d")
    next_date = check_date + timedelta(days=1)
    next_str = next_date.strftime("%Y-%m-%d")
    q = f'has:attachment subject:"{subject}"'
    if from_addr:
        q += f' from:{from_addr}'
    q += f' after:{date_str} before:{next_str}'
    resp = service.users().messages().list(userId=user_id, q=q, maxResults=50).execute()
    msgs = resp.get("messages", [])
    if not msgs:
        return None, None
    best = None
    best_date = 0
    for m in msgs:
        msg = service.users().messages().get(userId=user_id, id=m["id"], format="metadata", metadataHeaders=[]).execute()
        internalDate = int(msg.get("internalDate", 0))
        if internalDate > best_date:
            best = m["id"]
            best_date = internalDate
    return best, best_date

def find_csv_attachment_in_message(service, message_id, user_id="me"):
    msg = service.users().messages().get(userId=user_id, id=message_id, format="full").execute()
    payload = msg.get("payload", {})
    parts = payload.get("parts", [])
    def walk(parts):
        for p in parts:
            filename = p.get("filename")
            body = p.get("body", {})
            if filename and filename.lower().endswith(".csv"):
                att_id = body.get("attachmentId")
                if att_id:
                    return (filename, att_id)
            if p.get("parts"):
                found = walk(p.get("parts"))
                if found:
                    return found
        return None
    return walk(parts)

def download_attachment(service, message_id, attachment_id, user_id="me"):
    att = service.users().messages().attachments().get(userId=user_id, messageId=message_id, id=attachment_id).execute()
    data = att.get("data")
    if not data:
        return None
    raw = base64.urlsafe_b64decode(data.encode("utf-8"))
    return raw

def sanitize_table_name(s):
    s = re.sub(r"[^\w]+", "_", s).strip("_").lower()
    return s or "imported_csv"

def _safe_param_name(col_name: str) -> str:
    """Convert a column name into a safe SQLAlchemy bind-parameter name."""
    return re.sub(r"[^\w]", "_", col_name)

def upsert_dataframe(engine, df, table_name):
    """
    MySQL INSERT ... ON DUPLICATE KEY UPDATE for a DataFrame.
    Handles duplicate primary keys gracefully by updating existing rows.
    Returns the number of rows processed.
    """
    if df.empty:
        return 0
    cols = df.columns.tolist()
    safe_names = {c: _safe_param_name(c) for c in cols}
    col_list = ", ".join([f"`{c}`" for c in cols])
    placeholders = ", ".join([f":{safe_names[c]}" for c in cols])
    update_clause = ", ".join([f"`{c}` = VALUES(`{c}`)" for c in cols if c != "Case Number"])
    sql_str = f"INSERT INTO `{table_name}` ({col_list}) VALUES ({placeholders}) ON DUPLICATE KEY UPDATE {update_clause}"
    sql = text(sql_str)

    batch_size = 500
    total = len(df)
    processed = 0
    for start in range(0, total, batch_size):
        batch = df.iloc[start:start + batch_size]
        params_list = []
        for _, row in batch.iterrows():
            params = {}
            for c in cols:
                val = row[c]
                # convert numpy/pandas types to native Python
                if pd.isna(val):
                    params[safe_names[c]] = None
                elif hasattr(val, 'item'):
                    params[safe_names[c]] = val.item()
                else:
                    params[safe_names[c]] = val
            params_list.append(params)
        with engine.begin() as conn:
            conn.execute(sql, params_list)
        processed += len(batch)
    return processed

def process_once(engine, force: bool = False):
    """
    Main processing routine. If force=True, import latest message even if it's not newer than meta.
    Returns (True, message) on success, (False, error_message) on failure or nothing-to-do.
    """
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        return False, "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env"

    # find user refresh token
    user_row = find_user_row_with_refresh_token(engine)
    if not user_row:
        return False, "No user row with refresh_token found in DB"
    if DEBUG:
        print("User row:", user_row)

    if not user_row.get("refresh_token"):
        return False, "Found user row but refresh_token is NULL"

    refresh_tok = user_row.get("refresh_token")
    creds = Credentials(
        token=None,
        refresh_token=refresh_tok,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET,
        scopes=["https://www.googleapis.com/auth/gmail.readonly"],
    )
    try:
        creds.refresh(Request())
    except Exception as e:
        return False, f"Failed to refresh credentials: {e}"

    service = build("gmail", "v1", credentials=creds, cache_discovery=False)
    try:
        latest_mid, latest_internal_ms = find_latest_message_with_csv(service)
    except Exception as e:
        return False, f"Failed to list/fetch matching messages: {e}"

    if not latest_mid:
        return False, "No matching message found (subject/from/has:attachment)"

    try:
        latest_dt_utc = datetime.fromtimestamp(latest_internal_ms / 1000.0, timezone.utc)
        latest_dt_k = latest_dt_utc.astimezone(KOLKATA_TZ)
    except Exception:
        latest_dt_k = None

    # read meta
    last_message_id, last_internal_date = read_meta(engine)
    if DEBUG:
        print("Meta:", last_message_id, last_internal_date)
        print("Latest message:", latest_mid, latest_internal_ms, latest_dt_k)

    # Determine target table name early (so we can check existence & force import if missing)
    if TABLE_NAME:
        table_name = TABLE_NAME
    else:
        subject_safe = sanitize_table_name(SEARCH_SUBJECT)
        dt_suffix = datetime.now(KOLKATA_TZ).strftime("%Y%m%d")
        table_name = f"{subject_safe}_{dt_suffix}"

    # Check if table exists; if missing, force import (even if latest isn't newer)
    try:
        inspector = inspect(engine)
        existing_tables = inspector.get_table_names()
    except Exception:
        existing_tables = []
    if table_name not in existing_tables:
        if DEBUG:
            print(f"Target table '{table_name}' missing, forcing import.")
        force = True

    # if not newer and not forced -> nothing to do
    if not force and last_internal_date and int(latest_internal_ms) <= int(last_internal_date):
        return False, "Latest message is not newer than last processed message. Nothing to do."

    # check allowed lag
    now_utc = datetime.now(timezone.utc)
    if latest_dt_k:
        delta_seconds = (now_utc - latest_dt_utc).total_seconds()
        if delta_seconds > ALLOWED_LAG_SECONDS and not force:
            return False, f"Latest matching email is older than allowed lag ({delta_seconds/60:.1f} min). Not processing."

    # find attachment
    try:
        found = find_csv_attachment_in_message(service, latest_mid)
    except Exception as e:
        return False, f"Failed to fetch message parts: {e}"

    if not found:
        return False, "No CSV attachment found in the selected message."

    filename, attachment_id = found
    try:
        raw = download_attachment(service, latest_mid, attachment_id)
    except Exception as e:
        return False, f"Failed to download attachment: {e}"
    if not raw:
        return False, "Downloaded attachment empty."

    try:
        csv_content = raw.decode("utf-8", errors="replace")
        df = pd.read_csv(io.StringIO(csv_content))
    except Exception as e:
        return False, f"Failed to parse CSV into DataFrame: {e}"

    # Auto-fix NULL / empty return dates by falling back to Departure Date
    if RETURN_DATE_COL in df.columns and DEPARTURE_DATE_COL in df.columns:
        # Treat both NaN and empty/whitespace-only strings as missing
        null_mask = df[RETURN_DATE_COL].isna() | (
            df[RETURN_DATE_COL].astype(str).str.strip().isin(["", "nan", "None", "NaN", "NULL", "null"])
        )
        if null_mask.any():
            # Use .values to avoid index-alignment issues; copy the raw value verbatim
            df.loc[null_mask, RETURN_DATE_COL] = df.loc[null_mask, DEPARTURE_DATE_COL].values
            if DEBUG:
                print(f"Auto-fixed {null_mask.sum()} NULL/empty '{RETURN_DATE_COL}' values using '{DEPARTURE_DATE_COL}'")

    # -----------------------------------------------------------------------
    # VALIDATION: strip rows with invalid STUDENT_NUMBER_COL values, alert once.
    # validate_and_filter_df also normalises float-like IDs (e.g. 250172.0)
    # back to plain integers so the regex never rejects valid student numbers.
    # -----------------------------------------------------------------------
    original_len = len(df)
    df = validate_and_filter_df(df, context=f"process_once / {table_name}")
    if df.empty and original_len > 0:
        return False, (
            f"All {original_len} row(s) failed '{STUDENT_NUMBER_COL}' validation. "
            "Nothing imported. Check the alert email for details."
        )

    # write to DB using upsert to avoid duplicate key errors
    try:
        if table_name not in existing_tables:
            # Table doesn't exist yet — create it with the first batch
            df.to_sql(table_name, engine, if_exists="replace", index=False)
        else:
            upsert_dataframe(engine, df, table_name)
    except (IntegrityError, SQLAlchemyError) as e:
        error_msg = str(e)
        send_upsert_error_email(error_msg, context=f"process_once writing to {table_name}")
        return False, f"Failed to write DataFrame to DB (upsert): {e}"
    except Exception as e:
        return False, f"Failed to write DataFrame to DB: {e}"

    # update meta
    try:
        update_meta(engine, latest_mid, latest_internal_ms)
    except Exception as e:
        # final success but meta update failed — alert
        send_alert_email("NOUT warning: meta update failed", f"Import succeeded but meta update failed: {e}")
        return True, "Import succeeded but meta update failed"

    skipped = original_len - len(df)
    skipped_note = f" ({skipped} invalid row(s) skipped)" if skipped else ""
    return True, f"Successfully wrote {len(df)} rows to {table_name}{skipped_note}"

def seconds_until_next_window_start(now_k):
    """Compute seconds until next day's/ today's window start in Kolkata tz."""
    today_start = now_k.replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
    if now_k < today_start:
        delta = (today_start - now_k).total_seconds()
        return int(delta)
    tomorrow = (now_k + timedelta(days=1)).replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
    delta = (tomorrow - now_k).total_seconds()
    return int(delta)

def process_once_with_retry(engine, force: bool = False, max_retries: int = MAX_RETRIES):
    """Wrap process_once with retry logic and exponential backoff."""
    last_err = None
    for attempt in range(1, max_retries + 1):
        try:
            ok, message = process_once(engine, force=force)
            return ok, message
        except Exception as e:
            last_err = str(e)
            wait = RETRY_BACKOFF_BASE * (2 ** (attempt - 1))
            print(f"process_once attempt {attempt}/{max_retries} failed: {e}. Retrying in {wait}s...")
            if attempt == max_retries:
                send_alert_email("NOUT critical: process_once failed after retries",
                                 f"All {max_retries} attempts failed.\nLast error: {last_err}")
                return False, f"Failed after {max_retries} retries: {last_err}"
            time.sleep(wait)
    return False, f"Failed after {max_retries} retries: {last_err}"

def backfill_missed_dates(engine, service, days: int = BACKFILL_DAYS):
    """
    Check the last N days for missing data in nightout_report.
    For each missed date, find the email, download CSV, and upsert.
    Returns a dict of {date_str: result_message}.
    """
    results = {}
    now_k = datetime.now(KOLKATA_TZ)
    table_name = TABLE_NAME or sanitize_table_name(SEARCH_SUBJECT)

    # Check if target table exists
    try:
        inspector = inspect(engine)
        existing_tables = inspector.get_table_names()
    except Exception:
        existing_tables = []

    if table_name not in existing_tables:
        results["note"] = f"Table {table_name} does not exist yet, skipping backfill"
        return results

    for days_ago in range(days, 0, -1):
        check_date = (now_k - timedelta(days=days_ago)).date()
        date_str = check_date.strftime("%Y-%m-%d")
        try:
            mid, internal_ms = find_latest_message_for_date(service, check_date)
            if not mid:
                results[date_str] = "no_email_found"
                continue
            found = find_csv_attachment_in_message(service, mid)
            if not found:
                results[date_str] = "no_csv_attachment"
                continue
            filename, attachment_id = found
            raw = download_attachment(service, mid, attachment_id)
            if not raw:
                results[date_str] = "empty_attachment"
                continue
            csv_content = raw.decode("utf-8", errors="replace")
            df = pd.read_csv(io.StringIO(csv_content))
            if df.empty:
                results[date_str] = "empty_csv"
                continue
            # Auto-fix NULL / empty return dates by falling back to Departure Date
            if RETURN_DATE_COL in df.columns and DEPARTURE_DATE_COL in df.columns:
                null_mask = df[RETURN_DATE_COL].isna() | (
                    df[RETURN_DATE_COL].astype(str).str.strip().isin(["", "nan", "None", "NaN", "NULL", "null"])
                )
                if null_mask.any():
                    df.loc[null_mask, RETURN_DATE_COL] = df.loc[null_mask, DEPARTURE_DATE_COL].values
                    if DEBUG:
                        print(f"Backfill {date_str}: auto-fixed {null_mask.sum()} NULL/empty '{RETURN_DATE_COL}' values")

            # -------------------------------------------------------------------
            # VALIDATION: strip rows with invalid STUDENT_NUMBER_COL values.
            # validate_and_filter_df normalises float-like IDs before checking.
            # -------------------------------------------------------------------
            original_len = len(df)
            df = validate_and_filter_df(df, context=f"backfill / {date_str}")
            if df.empty and original_len > 0:
                results[date_str] = (
                    f"all_{original_len}_rows_failed_validation_skipped"
                )
                continue

            # Upsert the data
            upserted = upsert_dataframe(engine, df, table_name)
            skipped = original_len - len(df)
            skipped_note = f"_skipped_{skipped}_invalid" if skipped else ""
            results[date_str] = f"upserted_{upserted}_rows{skipped_note}"
            # Update meta if this email is newer
            _, current_internal = read_meta(engine)
            if current_internal is None or int(internal_ms) > int(current_internal):
                update_meta(engine, mid, internal_ms)
            if DEBUG:
                print(f"Backfill {date_str}: upserted {upserted} rows (skipped {skipped} invalid)")
        except (IntegrityError, SQLAlchemyError) as e:
            error_msg = str(e)
            try:
                send_upsert_error_email(error_msg, context=f"backfill for {date_str}")
            except Exception as mail_exc:
                print(f"Backfill {date_str}: failed to send upsert error email: {mail_exc}")
            results[date_str] = f"sql_error: {error_msg[:200]}"
        except Exception as e:
            results[date_str] = f"error: {str(e)[:200]}"
            print(f"Backfill error for {date_str}: {e}")
    return results

def worker_loop():
    engine = None
    try:
        engine = make_engine()
    except Exception as e:
        msg = f"Failed to create DB engine: {e}"
        print(msg)
        send_alert_email("NOUT startup error: DB engine", msg)
        with status_lock:
            status.update(last_status="error", last_error=msg)
        return

    # ensure meta table exists
    try:
        ensure_meta_table(engine)
    except Exception as e:
        msg = f"Failed creating meta table: {e}"
        print(msg)
        send_alert_email("NOUT startup error: meta table", msg)
        with status_lock:
            status.update(last_status="error", last_error=msg)
        return

    # On startup, if target table missing -> force import even if meta says we're up-to-date
    try:
        inspector = inspect(engine)
        existing_tables = inspector.get_table_names()
        if TABLE_NAME:
            target_table = TABLE_NAME
        else:
            subject_safe = sanitize_table_name(SEARCH_SUBJECT)
            dt_suffix = datetime.now(KOLKATA_TZ).strftime("%Y%m%d")
            target_table = f"{subject_safe}_{dt_suffix}"

        startup_force = False
        if target_table not in existing_tables:
            startup_force = True
            if DEBUG:
                print("Startup: target table missing -> startup_force=True")

        ok, message = process_once_with_retry(engine, force=startup_force)
        with status_lock:
            status["last_run"] = datetime.now().astimezone(KOLKATA_TZ).isoformat()
            status["last_status"] = "success" if ok else "no-op"
            status["last_error"] = None if ok else message
        if not ok and DEBUG:
            print("Startup check:", message)
        else:
            mid, internal = read_meta(engine)
            with status_lock:
                status["last_message_id"] = mid
                status["last_internal_date"] = internal
    except Exception as e:
        msg = f"Startup processing failed: {e}"
        print(msg)
        send_alert_email("NOUT startup error: initial processing", msg)
        with status_lock:
            status.update(last_status="error", last_error=msg)

    # Backfill missed dates on startup
    try:
        user_row = find_user_row_with_refresh_token(engine)
        if user_row and user_row.get("refresh_token"):
            creds = Credentials(
                token=None,
                refresh_token=user_row["refresh_token"],
                token_uri="https://oauth2.googleapis.com/token",
                client_id=GOOGLE_CLIENT_ID,
                client_secret=GOOGLE_CLIENT_SECRET,
                scopes=["https://www.googleapis.com/auth/gmail.readonly"],
            )
            creds.refresh(Request())
            service = build("gmail", "v1", credentials=creds, cache_discovery=False)
            backfill_results = backfill_missed_dates(engine, service)
            with status_lock:
                status["backfill_results"] = backfill_results
            if DEBUG:
                print("Backfill results:", backfill_results)
        else:
            print("Backfill skipped: no refresh token available")
    except Exception as e:
        msg = f"Backfill failed: {e}"
        print(msg)
        send_alert_email("NOUT startup warning: backfill failed", msg)

    # Initialize window state based on current meta
    now_k_startup = datetime.now(KOLKATA_TZ)
    startup_start = now_k_startup.replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
    startup_end = now_k_startup.replace(hour=WINDOW_END[0], minute=WINDOW_END[1], second=59, microsecond=0)
    prev_in_window = startup_start <= now_k_startup <= startup_end
    daily_processed = False
    mid, internal = read_meta(engine)
    if internal:
        try:
            last_dt_utc = datetime.fromtimestamp(internal / 1000.0, timezone.utc)
            last_dt_k = last_dt_utc.astimezone(KOLKATA_TZ)
            today_startup = now_k_startup.date()
            if last_dt_k.date() == today_startup:
                daily_processed = True
        except Exception:
            pass  # Invalid date, treat as not processed today

    # main continuous loop with crash protection
    while True:
      try:
        now_k = datetime.now(KOLKATA_TZ)
        start = now_k.replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
        end = now_k.replace(hour=WINDOW_END[0], minute=WINDOW_END[1], second=59, microsecond=0)
        in_window = start <= now_k <= end

        if in_window:
            if DEBUG:
                print("In active window — polling for new email...")
            with status_lock:
                status["running"] = True
                status["last_status"] = "active"
                status["last_error"] = None
            try:
                # Within window: if target table missing, force import.
                try:
                    inspector = inspect(engine)
                    existing_tables = inspector.get_table_names()
                except Exception:
                    existing_tables = []
                if TABLE_NAME:
                    target_table = TABLE_NAME
                else:
                    subject_safe = sanitize_table_name(SEARCH_SUBJECT)
                    dt_suffix = datetime.now(KOLKATA_TZ).strftime("%Y%m%d")
                    target_table = f"{subject_safe}_{dt_suffix}"
                force_now = False
                if target_table not in existing_tables:
                    force_now = True
                    if DEBUG:
                        print("Window: target table missing -> forcing import now")

                ok, message = process_once_with_retry(engine, force=force_now)
                if ok:
                    # Check if processed today's email
                    mid, internal = read_meta(engine)
                    if internal:
                        try:
                            last_dt_utc = datetime.fromtimestamp(internal / 1000.0, timezone.utc)
                            last_dt_k = last_dt_utc.astimezone(KOLKATA_TZ)
                            if last_dt_k.date() == now_k.date():
                                daily_processed = True
                        except Exception:
                            pass
                with status_lock:
                    status["last_run"] = datetime.now().astimezone(KOLKATA_TZ).isoformat()
                    status["last_status"] = "success" if ok else "no-op"
                    status["last_error"] = None if ok else message
                if DEBUG:
                    print("process_once:", ok, message)
                if ok:
                    mid, internal = read_meta(engine)
                    with status_lock:
                        status["last_message_id"] = mid
                        status["last_internal_date"] = internal
            except Exception as e:
                msg = f"Processing error during window: {e}"
                print(msg)
                send_alert_email("NOUT processing error", msg)
                with status_lock:
                    status.update(last_status="error", last_error=str(e))
            prev_in_window = True
            time.sleep(POLL_INTERVAL)
        else:
            # Check if we just exited the window without processing today's email
            if prev_in_window and not daily_processed:
                last_internal_date = read_meta(engine)[1]
                today_str = now_k.strftime("%Y-%m-%d")
                if last_internal_date:
                    last_dt_k = datetime.fromtimestamp(last_internal_date / 1000.0, timezone.utc).astimezone(KOLKATA_TZ)
                    last_str = last_dt_k.strftime("%Y-%m-%d")
                    if last_str != today_str:
                        msg = f"No new email arrived in the Gmail inbox by the end of the window ({WINDOW_END[0]:02d}:{WINDOW_END[1]:02d}). Last processed email is from {last_str}, expected for {today_str}."
                    else:
                        msg = f"No new email arrived in the Gmail inbox by the end of the window ({WINDOW_END[0]:02d}:{WINDOW_END[1]:02d}). Last processed email is from {last_str}."
                else:
                    msg = f"No new email arrived in the Gmail inbox by the end of the window ({WINDOW_END[0]:02d}:{WINDOW_END[1]:02d}). No previous emails processed."
                print(msg)
                send_alert_email("NOUT alert: Latest email missing", msg)

            prev_in_window = False
            with status_lock:
                status["running"] = False
                status["last_status"] = "sleeping"
            secs = seconds_until_next_window_start(now_k)
            if DEBUG:
                print(f"Outside window. Sleeping for {secs} seconds until next start.")
            sleep_chunk = 30
            while secs > 0:
                time.sleep(min(sleep_chunk, secs))
                secs -= sleep_chunk
                now_k = datetime.now(KOLKATA_TZ)
                # re-evaluate (manual run-now can still trigger process_once directly)
                start = now_k.replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
                end = now_k.replace(hour=WINDOW_END[0], minute=WINDOW_END[1], second=59, microsecond=0)
                if start <= now_k <= end:
                    break
      except Exception as e:
        msg = f"Worker loop crash (self-healing): {e}"
        print(msg)
        import traceback; traceback.print_exc()
        send_alert_email("NOUT CRITICAL: worker loop crash (auto-recovering)", msg)
        with status_lock:
            status.update(last_status="recovering", last_error=msg)
        time.sleep(60)  # wait before retrying the loop

def monitor_loop():
    try:
        engine = make_engine()
    except Exception as e:
        msg = f"Monitor failed to create DB engine: {e}"
        print(msg)
        # Guard send_alert_email so a broken SMTP config can't prevent startup.
        try:
            send_alert_email("NOUT monitor startup error: DB engine", msg)
        except Exception as mail_exc:
            print(f"Monitor: failed to send startup alert: {mail_exc}")
        return

    while True:
      try:
        any_insert = False
        now_k = datetime.now(KOLKATA_TZ)
        today = now_k.date()
        yesterday = today - timedelta(days=1)
        user_row = find_user_row_with_refresh_token(engine)
        if not user_row or not user_row.get("refresh_token"):
            print("Monitor: No refresh token")
            time.sleep(600)
            continue
        refresh_tok = user_row["refresh_token"]
        creds = Credentials(
            token=None,
            refresh_token=refresh_tok,
            token_uri="https://oauth2.googleapis.com/token",
            client_id=GOOGLE_CLIENT_ID,
            client_secret=GOOGLE_CLIENT_SECRET,
            scopes=["https://www.googleapis.com/auth/gmail.readonly"],
        )
        try:
            creds.refresh(Request())
        except Exception as e:
            print(f"Monitor: Failed refresh: {e}")
            time.sleep(600)
            continue
        service = build("gmail", "v1", credentials=creds, cache_discovery=False)
        for check_date in [yesterday, today]:
            # Each date is processed independently; an error on one must not
            # prevent the other from being checked.
            try:
                mid, internal_ms = find_latest_message_for_date(service, check_date)
                if not mid:
                    continue
                found = find_csv_attachment_in_message(service, mid)
                if not found:
                    continue
                filename, attachment_id = found
                raw = download_attachment(service, mid, attachment_id)
                if not raw:
                    continue
                csv_content = raw.decode("utf-8", errors="replace")
                try:
                    df = pd.read_csv(io.StringIO(csv_content))
                except Exception as parse_exc:
                    print(f"Monitor: Failed to parse CSV for {check_date}: {parse_exc}")
                    continue
                if 'Case Number' not in df.columns:
                    continue
                # Auto-fix NULL return dates by falling back to Departure Date
                if RETURN_DATE_COL in df.columns and DEPARTURE_DATE_COL in df.columns:
                    null_mask = df[RETURN_DATE_COL].isna()
                    if null_mask.any():
                        df.loc[null_mask, RETURN_DATE_COL] = df.loc[null_mask, DEPARTURE_DATE_COL]
                        if DEBUG:
                            print(f"Monitor {check_date}: auto-fixed {null_mask.sum()} NULL '{RETURN_DATE_COL}' values")

                # -------------------------------------------------------------------
                # VALIDATION: strip rows with invalid STUDENT_NUMBER_COL values.
                # validate_and_filter_df normalises float-like IDs before checking.
                # The alert email is sent inside validate_and_filter_df; failure to
                # send that email is silently caught there so the loop continues.
                # -------------------------------------------------------------------
                original_len = len(df)
                df = validate_and_filter_df(df, context=f"monitor_loop / {check_date}")
                if df.empty and original_len > 0:
                    print(
                        f"Monitor {check_date}: all {original_len} row(s) failed "
                        f"'{STUDENT_NUMBER_COL}' validation — nothing to upsert."
                    )
                    continue

                # If no TABLE_NAME, use date-specific table based on check_date
                dt_suffix = check_date.strftime("%Y%m%d")
                table_name = TABLE_NAME if TABLE_NAME else f"{sanitize_table_name(SEARCH_SUBJECT)}_{dt_suffix}"
                try:
                    inspector = inspect(engine)
                    existing_tables = inspector.get_table_names()
                except Exception:
                    existing_tables = []
                # Use upsert instead of manual missing-check + append
                try:
                    if table_name not in existing_tables:
                        df.to_sql(table_name, engine, if_exists="replace", index=False)
                    else:
                        upsert_dataframe(engine, df, table_name)
                    any_insert = True
                    # update meta if newer
                    _, current_internal = read_meta(engine)
                    if current_internal is None or internal_ms > current_internal:
                        update_meta(engine, mid, internal_ms)
                    skipped = original_len - len(df)
                    if DEBUG:
                        print(
                            f"Monitor {check_date}: upserted {len(df)} rows"
                            + (f", skipped {skipped} invalid" if skipped else "")
                        )
                except (IntegrityError, SQLAlchemyError) as sql_exc:
                    error_msg = str(sql_exc)
                    print(f"Monitor: SQL/upsert error for {check_date}: {error_msg}")
                    # Wrap alert email so a broken SMTP config never stalls the loop.
                    try:
                        send_upsert_error_email(error_msg, context=f"monitor_loop for {check_date}")
                    except Exception as mail_exc:
                        print(f"Monitor: failed to send upsert error email for {check_date}: {mail_exc}")
                except Exception as upsert_exc:
                    print(f"Monitor: Failed to upsert for {check_date}: {upsert_exc}")
                    try:
                        send_alert_email("NOUT monitor upsert error", str(upsert_exc))
                    except Exception as mail_exc:
                        print(f"Monitor: failed to send upsert alert for {check_date}: {mail_exc}")

            except Exception as date_exc:
                # Isolate per-date failures — log and move on to the next date.
                print(f"Monitor: unexpected error processing {check_date}: {date_exc}")
                import traceback; traceback.print_exc()
                try:
                    send_alert_email(
                        f"NOUT monitor error for {check_date}",
                        f"Unexpected error while processing {check_date}:\n{date_exc}"
                    )
                except Exception as mail_exc:
                    print(f"Monitor: failed to send per-date error alert: {mail_exc}")

        sleep_time = 1800 if not any_insert else 600
        time.sleep(sleep_time)
      except Exception as e:
        msg = f"Monitor loop crash (self-healing): {e}"
        print(msg)
        import traceback; traceback.print_exc()
        try:
            send_alert_email("NOUT CRITICAL: monitor loop crash (auto-recovering)", msg)
        except Exception as mail_exc:
            print(f"Monitor: failed to send crash alert: {mail_exc}")
        time.sleep(60)  # wait before retrying

# Flask endpoints
@app.route("/", methods=["GET"])
def index():
    with status_lock:
        st = dict(status)
    now_k = datetime.now(KOLKATA_TZ)
    secs = seconds_until_next_window_start(now_k)
    next_start = (now_k + timedelta(seconds=secs)).isoformat()
    st["next_window_start"] = next_start
    return jsonify(st)

@app.route("/run-now", methods=["POST"])
def run_now():
    """
    POST JSON: {"force": true} to force import regardless of meta.
    """
    payload = {}
    try:
        payload = request.get_json(force=True) or {}
    except Exception:
        payload = {}
    force_flag = bool(payload.get("force", False))

    def trigger():
        engine = make_engine()
        ok, message = process_once(engine, force=force_flag)
        with status_lock:
            status["last_run"] = datetime.now().astimezone(KOLKATA_TZ).isoformat()
            status["last_status"] = "success" if ok else "no-op"
            status["last_error"] = None if ok else message
        if not ok:
            send_alert_email("NOUT manual run error", f"Manual run result: {message}")

    t = threading.Thread(target=trigger, daemon=True)
    t.start()
    return jsonify({"status": "triggered", "force": force_flag}), 202

def start_worker_thread():
    t = threading.Thread(target=worker_loop, daemon=True)
    t.start()
    return t

def start_monitor_thread():
    t = threading.Thread(target=monitor_loop, daemon=True)
    t.start()
    return t

if __name__ == "__main__":
    # start background worker
    start_worker_thread()
    start_monitor_thread()
    # run Flask on 8050
    app.run(host="0.0.0.0", port=STATUS_PORT)