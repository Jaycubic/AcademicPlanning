#!/usr/bin/env python3
"""Nightly Salesforce CSV importer for app.studentsmajorminor."""

import argparse
import base64
import csv
import io
import logging
import os
import re
import smtplib
import sys
import time
from datetime import datetime, time as datetime_time, timedelta
from decimal import Decimal, InvalidOperation
from email.message import EmailMessage
from email.header import decode_header, make_header
from email.utils import parseaddr
from pathlib import Path
from zoneinfo import ZoneInfo


KOLKATA = ZoneInfo("Asia/Kolkata")
DEFAULT_SUBJECT = "Report results (PE with Major & Minor with email (AMS))"
DEFAULT_FROM = "nikhalesh.mishra@flame.edu.in"
ATTACHMENT_NAME_PREFIX = "PE with Major & Minor with email (AMS)"
DEFAULT_GMAIL_ACCOUNT = "poams@flame.edu.in"
TARGET_TABLE = "studentsmajorminor"
IMPORT_STATE_TABLE = "studentsmajorminor_import_state"
IMPORT_WINDOW_MINUTES = 10
BATCH_PATTERN = re.compile(r"\(([A-Za-z0-9]+)\).*?\b((?:19|20)\d{2})\b")
CODE_YEAR_PATTERN = re.compile(r"\b([A-Za-z]{3,6})\b.*?\b((?:19|20)\d{2})\b")
YEAR_PATTERN = re.compile(r"\b((?:19|20)\d{2})\b")
PAREN_CODE_PATTERN = re.compile(r"\(([A-Za-z0-9]+)\)")
NULL_VALUES = {"", "na", "n/a", "#n/a", "null", "none", "-", "tbd"}

SOURCE_FIELDS = {
    "student_id": "Student Number",
    "student_name": "Contact: Full Name",
    "email": "Contact Email",
    "major": "Contact: Major",
    "secondary_major": "Contact: Second Major",
    "minor": "Contact: Minor",
    "discipline_selection_approval": "Discipline Selection Approval",
    "discipline": "Discipline Option: Discipline Option Name",
    "discipline_description": "Discipline Description",
    "cgpa": "GPA",
    "degree": "Degree",
}

REQUIRED_HEADERS = {
    "Contact: Primary Contact Type",
    *SOURCE_FIELDS.values(),
    "Program Plan: Program Plan Name",
}


def clean_value(value):
    if value is None:
        return None
    value = str(value).strip()
    return None if value.casefold() in NULL_VALUES else value


def infer_program_code(degree=None):
    if degree:
        deg_lower = str(degree).lower()
        if any(kw in deg_lower for kw in ("master", "mba", "pgb", "postgraduate")):
            return "PGB"
        if any(kw in deg_lower for kw in ("design", "bdes")):
            return "BDES"
    return "UGLE"


def infer_year_from_student_id(student_id):
    if not student_id:
        return None
    clean_id = re.sub(r"\D", "", str(student_id))
    if len(clean_id) >= 4:
        prefix = clean_id[:2]
        if prefix.isdigit():
            val = int(prefix)
            if 10 <= val <= 50:
                return str(2000 + val)
            if 70 <= val <= 99:
                return str(1900 + val)
    return None


def make_batch(program_plan=None, student_id=None, degree=None):
    """Extract or infer batch code (e.g. 'UGLE2023').

    1. Checks for '(CODE) YEAR' in program_plan.
    2. Checks for 'CODE YEAR' in program_plan.
    3. If program_plan has 4-digit year, pairs it with inferred program code from degree.
    4. If program_plan has '(CODE)', pairs it with year inferred from student_id.
    5. Infers year from student_id (e.g. '230952' -> 2023) and code from degree.
    """
    if program_plan:
        plan_str = str(program_plan).strip()
        match = BATCH_PATTERN.search(plan_str)
        if match:
            return f"{match.group(1).upper()}{match.group(2)}"

        match = CODE_YEAR_PATTERN.search(plan_str)
        if match:
            return f"{match.group(1).upper()}{match.group(2)}"

        year_match = YEAR_PATTERN.search(plan_str)
        if year_match:
            code = infer_program_code(degree)
            return f"{code}{year_match.group(1)}"

        code_match = PAREN_CODE_PATTERN.search(plan_str)
        if code_match:
            id_year = infer_year_from_student_id(student_id)
            if id_year:
                return f"{code_match.group(1).upper()}{id_year}"

    id_year = infer_year_from_student_id(student_id)
    if id_year:
        code = infer_program_code(degree)
        return f"{code}{id_year}"

    return None


def parse_cgpa(value, line_number):
    value = clean_value(value)
    if value is None:
        return None
    try:
        result = Decimal(value.replace(",", "."))
    except InvalidOperation as error:
        raise ValueError(f"CSV row {line_number}: GPA is not numeric") from error
    if not result.is_finite():
        raise ValueError(f"CSV row {line_number}: GPA is not a finite number")
    return result.quantize(Decimal("0.01"))


def parse_student_csv(csv_bytes):
    try:
        content = csv_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = csv_bytes.decode("cp1252")

    reader = csv.DictReader(io.StringIO(content, newline=""))
    if not reader.fieldnames:
        raise ValueError("CSV is missing its header row")
    reader.fieldnames = [str(header or "").strip() for header in reader.fieldnames]
    missing_headers = sorted(REQUIRED_HEADERS.difference(reader.fieldnames))
    if missing_headers:
        raise ValueError(f"CSV is missing required columns: {', '.join(missing_headers)}")

    records_by_id = {}
    duplicate_count = 0
    eligible_rows = 0
    for line_number, raw_row in enumerate(reader, start=2):
        row = {str(key).strip(): value for key, value in raw_row.items() if key is not None}
        contact_type = (clean_value(row.get("Contact: Primary Contact Type")) or "").casefold()
        if contact_type != "student":
            continue

        eligible_rows += 1
        record = {key: clean_value(row.get(source)) for key, source in SOURCE_FIELDS.items()}
        student_id = record["student_id"]
        if student_id and re.fullmatch(r"\d+\.0", student_id):
            student_id = student_id[:-2]
            record["student_id"] = student_id
        if not student_id:
            raise ValueError(f"CSV row {line_number}: Student Number is required for Student records")

        for field in ("student_name", "email"):
            if not record[field]:
                raise ValueError(f"CSV row {line_number}: {SOURCE_FIELDS[field]} is required for Student records")

        program_plan = clean_value(row.get("Program Plan: Program Plan Name"))
        degree = record.get("degree")
        batch = make_batch(program_plan, student_id=student_id, degree=degree)
        if not batch:
            batch = "UNKNOWN"
        record["batch"] = batch
        record["cgpa"] = parse_cgpa(row.get("GPA"), line_number)

        if student_id in records_by_id:
            duplicate_count += 1
        records_by_id[student_id] = record

    if duplicate_count:
        logging.warning(
            "CSV contains %d duplicate Student Number(s); keeping the last occurrence for each",
            duplicate_count,
        )

    records = list(records_by_id.values())
    if not records:
        raise ValueError(f"CSV contains no valid Student rows ({eligible_rows} eligible rows found)")
    return records


def resolve_environment_path():
    return Path(__file__).resolve().parents[1] / ".env"


def load_environment():
    try:
        from dotenv import load_dotenv
    except ImportError as error:
        raise RuntimeError("python-dotenv is required; install the Python importer requirements") from error

    env_path = resolve_environment_path()
    if not env_path.is_file():
        raise FileNotFoundError(f"Required importer environment file not found: {env_path}")
    load_dotenv(env_path, override=True)
    logging.info("Loaded importer configuration from %s", env_path)


def send_alert_email(subject, body, recipient=None):
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    email_user = os.getenv("EMAIL_USER")
    email_pass = os.getenv("EMAIL_PASS")
    to_address = recipient or os.getenv("ALERT_TO", "student.awards@flame.edu.in")
    if not email_user or not email_pass or not to_address:
        logging.warning(
            "Email alert not sent: configure EMAIL_USER, EMAIL_PASS, and the alert recipient in server/.env"
        )
        return False

    message = EmailMessage()
    message["From"] = email_user
    message["To"] = to_address
    message["Subject"] = subject
    message.set_content(body)
    try:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=30) as smtp:
            smtp.ehlo()
            smtp.starttls()
            smtp.login(email_user, email_pass)
            smtp.send_message(message)
        logging.info("Alert email sent to %s: %s", to_address, subject)
        return True
    except (OSError, smtplib.SMTPException):
        logging.exception("Failed to send alert email to %s", to_address)
        return False


def notify_import_failure(error, context):
    recipient = os.getenv("UPSERT_ERROR_EMAIL", "jofrey.joseph@flame.edu.in")
    body = (
        "The Students Major/Minor ERP import failed.\n\n"
        f"Time: {datetime.now(KOLKATA).isoformat()}\n"
        f"Context: {context}\n"
        f"Error: {error}\n\n"
        "The importer will remain scheduled and will try again at the next run."
    )
    send_alert_email("Students Major/Minor import error", body, recipient)


def create_engine():
    try:
        from sqlalchemy import create_engine as sqlalchemy_create_engine
        from sqlalchemy.engine import URL
    except ImportError as error:
        raise RuntimeError("SQLAlchemy and psycopg2 are required; install the Python importer requirements") from error

    database_url = URL.create(
        "postgresql+psycopg2",
        username=os.getenv("DBP_USER") or "postgres",
        password=os.getenv("DBP_PASSWORD") or "",
        host=os.getenv("DBP_HOST") or "127.0.0.1",
        port=int(os.getenv("DBP_PORT") or "5432"),
        database=os.getenv("DBP_NAME") or "academicplanning",
    )
    return sqlalchemy_create_engine(
        database_url,
        echo=False,
        pool_size=10,
        max_overflow=0,
        pool_timeout=30,
        pool_recycle=10,
    )


def create_gmail_service(engine):
    try:
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build
        from sqlalchemy import text
    except ImportError as error:
        raise RuntimeError("Google API client libraries are required; install the Python importer requirements") from error

    client_id = os.getenv("GOOGLE_CLIENT_ID")
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET")
    gmail_account = DEFAULT_GMAIL_ACCOUNT
    if not client_id or not client_secret:
        raise RuntimeError("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured")

    with engine.connect() as connection:
        refresh_token = connection.execute(
            text(
                "SELECT refresh_token FROM app.users "
                "WHERE LOWER(email) = LOWER(:email) AND refresh_token IS NOT NULL "
                "ORDER BY id DESC LIMIT 1"
            ),
            {"email": gmail_account},
        ).scalar_one_or_none()
    if not refresh_token:
        raise RuntimeError(f"No Gmail refresh token found in app.users for {gmail_account}")

    credentials = Credentials(
        token=None,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=client_id,
        client_secret=client_secret,
        scopes=["https://www.googleapis.com/auth/gmail.readonly"],
    )
    try:
        credentials.refresh(Request())
    except Exception as error:
        raise RuntimeError(
            "Could not refresh the POAMS Gmail authorization. The stored refresh token must "
            "be issued by the same GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET used by this "
            "importer. Ensure the importer loads the same OAuth configuration as the web "
            "app, then sign in as poams@flame.edu.in again and grant Gmail readonly access."
        ) from error
    return build("gmail", "v1", credentials=credentials, cache_discovery=False)


def decoded_header(headers, name):
    value = next((item.get("value", "") for item in headers if item.get("name", "").casefold() == name.casefold()), "")
    return str(make_header(decode_header(value)))


def _search_gmail_messages(service, query):
    """Run a Gmail search query and return the newest matching message (full format), or None.

    Mirrors the proven NOUT.py approach: trust the Gmail query filter, fetch only
    metadata to rank by internalDate, then fetch full content for the single best
    candidate.  This avoids the brittle exact-match re-validation on decoded
    Subject / From headers that was silently discarding valid emails.
    """
    response = service.users().messages().list(
        userId="me",
        q=query,
        maxResults=50,
    ).execute()
    messages = response.get("messages", [])
    if not messages:
        logging.debug("Gmail query returned 0 results: %s", query)
        return None
    logging.debug("Gmail query returned %d result(s): %s", len(messages), query)

    # Pick the newest message by internalDate (metadata-only fetch for speed)
    best_id = None
    best_date = 0
    for msg in messages:
        meta = service.users().messages().get(
            userId="me",
            id=msg["id"],
            format="metadata",
            metadataHeaders=[],
        ).execute()
        internal_date = int(meta.get("internalDate", 0))
        if internal_date > best_date:
            best_id = msg["id"]
            best_date = internal_date

    if not best_id:
        return None

    received_at = datetime.fromtimestamp(best_date / 1000, tz=KOLKATA)
    logging.info(
        "Selected newest matching email: message %s received at %s",
        best_id,
        received_at.isoformat(),
    )
    return service.users().messages().get(
        userId="me",
        id=best_id,
        format="full",
    ).execute()


def latest_matching_message(service, target_date):
    """Find the newest matching report email for a specific date."""
    from_addr = os.getenv("SEARCH_FROM", DEFAULT_FROM).strip()
    subject = os.getenv("SEARCH_SUBJECT", DEFAULT_SUBJECT).strip()
    next_date = target_date + timedelta(days=1)
    query = (
        f'has:attachment from:{from_addr} subject:"{subject}" '
        f"after:{target_date:%Y/%m/%d} before:{next_date:%Y/%m/%d}"
    )
    return _search_gmail_messages(service, query)


def latest_matching_message_any_date(service):
    """Find the newest matching report email regardless of date.

    Tries subject+from query first; falls back to searching by the known
    attachment filename prefix in case the subject was changed upstream.
    """
    from_addr = os.getenv("SEARCH_FROM", DEFAULT_FROM).strip()
    subject = os.getenv("SEARCH_SUBJECT", DEFAULT_SUBJECT).strip()
    query = f'has:attachment from:{from_addr} subject:"{subject}"'
    result = _search_gmail_messages(service, query)
    if result:
        return result

    # Fallback: search by attachment filename prefix
    attachment_prefix = os.getenv("ATTACHMENT_NAME_PREFIX", ATTACHMENT_NAME_PREFIX)
    fallback_query = f'has:attachment from:{from_addr} filename:"{attachment_prefix}"'
    logging.info("Primary subject search found nothing; trying attachment filename search")
    return _search_gmail_messages(service, fallback_query)


def find_csv_part(parts):
    for part in parts or []:
        filename = part.get("filename", "")
        body = part.get("body", {})
        if filename.lower().endswith(".csv"):
            return filename, body
        found = find_csv_part(part.get("parts", []))
        if found:
            return found
    return None


def download_csv(service, message):
    found = find_csv_part(message.get("payload", {}).get("parts", []))
    if not found:
        raise ValueError("Matching report email has no CSV attachment")
    _, body = found
    data = body.get("data")
    attachment_id = body.get("attachmentId")
    if attachment_id:
        attachment = service.users().messages().attachments().get(
            userId="me",
            messageId=message["id"],
            id=attachment_id,
        ).execute()
        data = attachment.get("data")
    if not data:
        raise ValueError("CSV attachment is empty")
    return base64.urlsafe_b64decode(data.encode("ascii"))


def ensure_import_schema(connection):
    """Ensure required columns, import state table, and singleton state row exist."""
    from sqlalchemy import text

    connection.execute(
        text(
            f"ALTER TABLE app.{TARGET_TABLE} "
            f"ADD COLUMN IF NOT EXISTS discipline_selection_approval TEXT"
        )
    )
    connection.execute(
        text(
            f"ALTER TABLE app.{TARGET_TABLE} "
            f"ALTER COLUMN batch DROP NOT NULL"
        )
    )
    connection.execute(
        text(
            f"CREATE TABLE IF NOT EXISTS app.{IMPORT_STATE_TABLE} ("
            f"id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id), "
            f"initial_snapshot_completed BOOLEAN NOT NULL DEFAULT FALSE, "
            f"last_gmail_message_id TEXT, "
            f"last_imported_at TIMESTAMPTZ"
            f")"
        )
    )
    connection.execute(
        text(
            f"INSERT INTO app.{IMPORT_STATE_TABLE} (id) "
            f"VALUES (TRUE) "
            f"ON CONFLICT (id) DO NOTHING"
        )
    )


def import_message(engine, message_id, csv_bytes, force=False):
    from sqlalchemy import text

    records = parse_student_csv(csv_bytes)
    columns = [
        "student_id",
        "student_name",
        "email",
        "major",
        "secondary_major",
        "minor",
        "discipline_selection_approval",
        "discipline",
        "discipline_description",
        "cgpa",
        "degree",
        "batch",
    ]
    bind_names = ", ".join(f":{column}" for column in columns)
    column_names = ", ".join(columns)
    update_values = ", ".join(
        f"{column} = EXCLUDED.{column}" for column in columns if column != "student_id"
    )
    upsert_sql = text(
        f"INSERT INTO app.{TARGET_TABLE} ({column_names}) "
        f"VALUES ({bind_names}) "
        f"ON CONFLICT (student_id) DO UPDATE SET {update_values}"
    )

    with engine.begin() as connection:
        ensure_import_schema(connection)

        state = connection.execute(
            text(
                f"SELECT initial_snapshot_completed, last_gmail_message_id "
                f"FROM app.{IMPORT_STATE_TABLE} WHERE id = TRUE FOR UPDATE"
            )
        ).mappings().one()

        target_empty = connection.execute(
            text(f"SELECT COUNT(*) FROM app.{TARGET_TABLE}")
        ).scalar() == 0

        if not target_empty and not force and state["last_gmail_message_id"] == message_id:
            return 0, False

        initial_import = not state["initial_snapshot_completed"] or target_empty
        if initial_import:
            connection.execute(text(f"TRUNCATE TABLE app.{TARGET_TABLE} RESTART IDENTITY"))

        for start in range(0, len(records), 500):
            chunk = records[start:start + 500]
            connection.execute(upsert_sql, [{column: record[column] for column in columns} for record in chunk])

        connection.execute(
            text(
                f"UPDATE app.{IMPORT_STATE_TABLE} "
                f"SET initial_snapshot_completed = TRUE, "
                f"last_gmail_message_id = :message_id, last_imported_at = NOW() "
                f"WHERE id = TRUE"
            ),
            {"message_id": message_id},
        )
    return len(records), initial_import


def is_target_table_empty(engine):
    """Return True if the studentsmajorminor table has zero rows."""
    from sqlalchemy import text

    with engine.connect() as connection:
        count = connection.execute(
            text(f"SELECT COUNT(*) FROM app.{TARGET_TABLE}")
        ).scalar()
    return count == 0


def process_for_date(engine, service, target_date):
    message = latest_matching_message(service, target_date)
    if not message:
        return False
    csv_bytes = download_csv(service, message)
    count, initial_import = import_message(engine, message["id"], csv_bytes)
    if count:
        action = "initial snapshot loaded" if initial_import else "records upserted"
        logging.info("SUCCESS: %s: %d Student records %s", TARGET_TABLE, count, action)
    else:
        logging.info("SUCCESS: Gmail message %s was already imported", message["id"])
    return True


def process_latest_available(engine, service):
    """Find and import the latest matching email regardless of date."""
    message = latest_matching_message_any_date(service)
    if not message:
        return False
    received_at = datetime.fromtimestamp(
        int(message.get("internalDate", "0")) / 1000,
        tz=KOLKATA,
    )
    logging.info(
        "Found latest matching report email from %s (message %s)",
        received_at.isoformat(),
        message["id"],
    )
    csv_bytes = download_csv(service, message)
    count, initial_import = import_message(engine, message["id"], csv_bytes, force=True)
    if count:
        action = "initial snapshot loaded" if initial_import else "records upserted"
        logging.info("SUCCESS: %s: %d Student records %s", TARGET_TABLE, count, action)
    else:
        logging.info("SUCCESS: Gmail message %s was already imported", message["id"])
    return True


def run_once():
    load_environment()
    engine = create_engine()
    service = create_gmail_service(engine)
    if not process_for_date(engine, service, datetime.now(KOLKATA).date()):
        logging.error("No matching CSV report email found for today")
        return 1
    return 0


def run_scheduler():
    load_environment()
    engine = create_engine()
    service = create_gmail_service(engine)
    poll_seconds = max(5, int(os.getenv("POLL_INTERVAL", "20")))

    # On startup: if the target table is empty, immediately import the latest
    # available report email regardless of date so data is available right away.
    try:
        table_empty = is_target_table_empty(engine)
    except Exception:
        logging.exception("Could not check if %s is empty; falling back to today-only startup check", TARGET_TABLE)
        table_empty = False

    if table_empty:
        logging.info(
            "Startup check: %s table is empty — searching for the latest available report email (any date)",
            TARGET_TABLE,
        )
        try:
            if not process_latest_available(engine, service):
                logging.warning(
                    "Startup check: no matching report email found in mailbox; "
                    "table remains empty until a report arrives"
                )
        except Exception as error:
            logging.exception("Startup import from latest email failed; nightly schedule remains active")
            notify_import_failure(error, "Startup import (table empty, latest email)")
    else:
        today = datetime.now(KOLKATA).date()
        try:
            if not process_for_date(engine, service, today):
                logging.info("Startup check: no matching report email for today; table already has data")
        except Exception as error:
            logging.exception("Startup import attempt failed; nightly schedule remains active")
            notify_import_failure(error, "Immediate startup attempt")

    while True:
        now = datetime.now(KOLKATA)
        start = datetime.combine(now.date(), datetime_time(23, 0), tzinfo=KOLKATA)
        end = start + timedelta(minutes=IMPORT_WINDOW_MINUTES)
        if now < start:
            logging.info(
                "Next scheduled import window: %s through %s",
                start.isoformat(),
                end.isoformat(),
            )
            time.sleep(max(1, (start - now).total_seconds()))
            continue

        if now > end:
            try:
                if not process_for_date(engine, service, now.date()):
                    message = (
                        f"No matching report arrived between {start.isoformat()} "
                        f"and {end.isoformat()}."
                    )
                    logging.error(message)
                    send_alert_email(
                        "Students Major/Minor report email missing",
                        f"The scheduled report was not found during the 10-minute import window.\n\n"
                        f"Expected sender: {os.getenv('SEARCH_FROM', DEFAULT_FROM)}\n"
                        f"Expected subject: {os.getenv('SEARCH_SUBJECT', DEFAULT_SUBJECT)}\n"
                        f"Window: {start.isoformat()} - {end.isoformat()}",
                    )
            except Exception as error:
                logging.exception("Late scheduled import attempt failed")
                notify_import_failure(error, "Late scheduled attempt")
            next_day = now.date() + timedelta(days=1)
            start = datetime.combine(next_day, datetime_time(23, 0), tzinfo=KOLKATA)
            logging.info("Next scheduled import window starts at %s", start.isoformat())
            time.sleep(max(1, (start - datetime.now(KOLKATA)).total_seconds()))
            continue

        logging.info("Scheduled import window is open; checking for today's report")
        imported_or_failed = False
        while datetime.now(KOLKATA) <= end:
            try:
                if process_for_date(engine, service, now.date()):
                    imported_or_failed = True
                    break
            except Exception as error:
                logging.exception("Students Major/Minor scheduled import failed")
                notify_import_failure(error, "Nightly scheduled import")
                imported_or_failed = True
                break
            time.sleep(poll_seconds)
        if not imported_or_failed:
            message = (
                f"No matching report arrived during the 10-minute import window "
                f"({start.isoformat()} - {end.isoformat()})."
            )
            logging.error(message)
            send_alert_email(
                "Students Major/Minor report email missing",
                f"{message}\n\n"
                f"Expected sender: {os.getenv('SEARCH_FROM', DEFAULT_FROM)}\n"
                f"Expected subject: {os.getenv('SEARCH_SUBJECT', DEFAULT_SUBJECT)}",
            )


class BelowErrorFilter(logging.Filter):
    def filter(self, record):
        return record.levelno < logging.ERROR


def configure_logging():
    stdout_handler = logging.StreamHandler(sys.stdout)
    stdout_handler.addFilter(BelowErrorFilter())
    stderr_handler = logging.StreamHandler(sys.stderr)
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[stdout_handler, stderr_handler],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--once",
        action="store_true",
        help="Import today's matching email once, then exit",
    )
    args = parser.parse_args()
    configure_logging()
    try:
        if args.once:
            return run_once()
        run_scheduler()
    except KeyboardInterrupt:
        logging.info("Importer stopped")
        return 0
    except Exception:
        logging.exception("Students Major/Minor importer stopped due to an error")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
