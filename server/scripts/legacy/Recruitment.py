#!/usr/bin/env python3
"""
recruitment_attachments_to_drive.py

Fetches all Gmail attachments from emails whose subject matches
"New application: Head of Branding & Communications from" (sent to
recruitments@flame.edu.in) and uploads them to a specified Google Drive folder.

OAuth credentials (refresh_token) are read from the PostgreSQL database
in the app.users table.

Usage:
    python3 recruitment_attachments_to_drive.py

Or with a custom .env file:
    ENV_PATH=".env.local" python3 recruitment_attachments_to_drive.py

Required .env variables:
    DBP_NAME, DBP_USER, DBP_PASSWORD, DBP_HOST, DBP_PORT
    GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET

Optional:
    GMAIL_USER_EMAIL     (default: recruitments@flame.edu.in)
    SEARCH_SUBJECT       (default: New application: Head of Branding & Communications from)
    DRIVE_FOLDER_ID      (default: 1_33BYqrtSujCsyL3VHnnWA84W9LPaxys)
    MAX_RESULTS          (default: 500 — max emails to scan per run)
    SKIP_DUPLICATES      (default: 1 — skip files already in Drive folder)
    DEBUG                (default: 0)

Install dependencies:
    pip install google-auth google-auth-oauthlib google-auth-httplib2 \
                google-api-python-client psycopg2-binary python-dotenv
"""

import os
import sys
import base64
import mimetypes
import io
from datetime import datetime, timezone
from urllib.parse import quote_plus

from dotenv import load_dotenv

# ── Load .env ─────────────────────────────────────────────────────────────────
load_dotenv(os.getenv("ENV_PATH", ".env"))

# ── Config ────────────────────────────────────────────────────────────────────
DBP_NAME     = os.getenv("DBP_NAME",     "academicplanning")
DBP_USER     = os.getenv("DBP_USER",     "jofrey")
DBP_PASSWORD = os.getenv("DBP_PASSWORD", os.getenv("DBP_PASS", "2025"))
DBP_HOST     = os.getenv("DBP_HOST",     "localhost")
DBP_PORT     = os.getenv("DBP_PORT",     "5432")

GOOGLE_CLIENT_ID     = os.getenv("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")

GMAIL_USER_EMAIL = os.getenv("GMAIL_USER_EMAIL", "recruitments@flame.edu.in")
# Subject prefix — Gmail will match any email whose subject STARTS WITH this string,
# so "New application: Head of Branding & Communications from James Smith" is matched.
SEARCH_SUBJECT   = os.getenv(
    "SEARCH_SUBJECT",
    "New application: Head of Branding & Communications from"
)
DRIVE_FOLDER_ID  = os.getenv("DRIVE_FOLDER_ID", "1_33BYqrtSujCsyL3VHnnWA84W9LPaxys")
MAX_RESULTS      = int(os.getenv("MAX_RESULTS", "500"))
SKIP_DUPLICATES  = os.getenv("SKIP_DUPLICATES", "1") == "1"
DEBUG            = os.getenv("DEBUG", "0") == "1"

# No scopes are declared here — the token already carries whatever scopes
# were granted when recruitments@flame.edu.in authorised through the app's
# Google OAuth flow (googleSignIn in authController.js).
# If a scope is missing in Google Cloud Console the API will return a 403
# and the error handler below will surface it with a clear message.


# ── Helpers ───────────────────────────────────────────────────────────────────
def log(msg: str):
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}")


def die(msg: str):
    log(f"FATAL: {msg}")
    sys.exit(1)


# ── Database — read refresh token ─────────────────────────────────────────────
def get_refresh_token_from_db() -> str:
    """
    Connect to the academicplanning PostgreSQL DB and return the refresh_token
    for GMAIL_USER_EMAIL from app.users.
    """
    try:
        import psycopg2
    except ImportError:
        die("psycopg2 not installed. Run: pip install psycopg2-binary")

    conn_str = (
        f"host={DBP_HOST} port={DBP_PORT} dbname={DBP_NAME} "
        f"user={DBP_USER} password={DBP_PASSWORD}"
    )
    if DEBUG:
        log(f"Connecting to PostgreSQL: {DBP_HOST}:{DBP_PORT}/{DBP_NAME} as {DBP_USER}")

    try:
        conn = psycopg2.connect(conn_str)
    except Exception as e:
        die(f"Cannot connect to PostgreSQL: {e}")

    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT refresh_token, access_token, expiry_date "
                "FROM app.users "
                "WHERE email = %s "
                "LIMIT 1",
                (GMAIL_USER_EMAIL,)
            )
            row = cur.fetchone()
    except Exception as e:
        conn.close()
        die(f"DB query failed: {e}")
    finally:
        conn.close()

    if not row:
        die(
            f"No user row found in app.users for email '{GMAIL_USER_EMAIL}'. "
            "Make sure the account has been OAuth-authorised through your app."
        )

    refresh_token, access_token, expiry_date = row
    if not refresh_token:
        die(
            f"User '{GMAIL_USER_EMAIL}' exists in app.users but refresh_token is NULL. "
            "The account needs to re-authorise via OAuth to grant a refresh token."
        )

    if DEBUG:
        log(f"Retrieved refresh_token for {GMAIL_USER_EMAIL} (expiry_date={expiry_date})")

    return refresh_token


# ── Google OAuth credentials ──────────────────────────────────────────────────
def build_credentials(refresh_token: str):
    """
    Use the refresh_token stored in app.users to obtain a live access token.

    Scopes are NOT declared here — they were already baked into the token when
    the account authorised through the app's Google OAuth consent screen.
    If a required scope is missing in Google Cloud Console the API call will
    return a 403 and _handle_api_error() will surface it with a clear message.
    """
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        die(
            "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in .env. "
            "These must match the OAuth client used when recruitments@flame.edu.in "
            "originally authorised the app."
        )

    try:
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import Request
        from google.auth.exceptions import RefreshError, TransportError
    except ImportError:
        die("google-auth not installed. Run: pip install google-auth google-auth-httplib2")

    # No scopes= here — pass None so the library does not override what was
    # originally consented to. The token is used as-is.
    creds = Credentials(
        token=None,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET,
    )

    try:
        creds.refresh(Request())
    except RefreshError as e:
        err_lower = str(e).lower()
        # Token revoked or expired beyond refresh — user must re-auth via the app
        if "token has been expired or revoked" in err_lower or "invalid_grant" in err_lower:
            die(
                f"REFRESH TOKEN INVALID for '{GMAIL_USER_EMAIL}':\n"
                f"  Error: {e}\n"
                "  The stored refresh_token has been revoked or expired.\n"
                "  Fix: Log in again as recruitments@flame.edu.in through the app "
                "  so a fresh token is saved to app.users."
            )
        die(f"Failed to refresh OAuth token: {e}")
    except TransportError as e:
        die(f"Network error while refreshing token: {e}")
    except Exception as e:
        die(f"Unexpected error refreshing credentials: {e}")

    if DEBUG:
        log(f"Token refreshed successfully. Valid until: {creds.expiry}")

    return creds


# ── Gmail helpers ─────────────────────────────────────────────────────────────
def fetch_all_matching_messages(gmail_service) -> list[dict]:
    """
    Return all message stubs ({id, threadId}) whose subject contains
    SEARCH_SUBJECT and have at least one attachment, for GMAIL_USER_EMAIL.
    Handles Gmail pagination automatically.
    """
    # Gmail subject: search does keyword matching, NOT exact/full-string matching.
    # "New application: Head of Branding & Communications from James Smith" is
    # matched by searching the fixed prefix before the applicant name.
    # We strip " from" and everything after it so the variable name never breaks the query.
    subject_prefix = SEARCH_SUBJECT.split(" from")[0].strip()
    query = f'has:attachment subject:"{subject_prefix}"'
    log(f"Gmail search query: {query} (full subject prefix: {SEARCH_SUBJECT!r})")

    messages = []
    page_token = None

    while True:
        kwargs = {
            "userId": "me",
            "q": query,
            "maxResults": min(MAX_RESULTS - len(messages), 500),  # Gmail max per page = 500
        }
        if page_token:
            kwargs["pageToken"] = page_token

        try:
            resp = gmail_service.users().messages().list(**kwargs).execute()
        except Exception as e:
            _handle_api_error(e, context="listing Gmail messages")

        batch = resp.get("messages", [])
        messages.extend(batch)
        log(f"  Fetched {len(batch)} message stubs (total so far: {len(messages)})")

        page_token = resp.get("nextPageToken")
        if not page_token or len(messages) >= MAX_RESULTS:
            break

    log(f"Found {len(messages)} matching email(s).")
    return messages


def get_all_attachments_in_message(gmail_service, message_id: str) -> list[dict]:
    """
    Given a message id, return a list of attachment descriptors:
        { filename, attachment_id, mime_type, size }
    """
    try:
        msg = gmail_service.users().messages().get(
            userId="me", id=message_id, format="full"
        ).execute()
    except Exception as e:
        _handle_api_error(e, context=f"fetching message {message_id}")

    subject = _get_header(msg, "Subject")
    date    = _get_header(msg, "Date")
    from_   = _get_header(msg, "From")

    if DEBUG:
        log(f"  Message {message_id}: From={from_!r} Date={date!r} Subject={subject!r}")

    attachments = []
    _walk_parts(msg.get("payload", {}), attachments)
    return attachments, subject, date, from_


def _get_header(msg: dict, name: str) -> str:
    headers = msg.get("payload", {}).get("headers", [])
    for h in headers:
        if h.get("name", "").lower() == name.lower():
            return h.get("value", "")
    return ""


def _walk_parts(part: dict, out: list):
    """Recursively walk MIME parts and collect attachment descriptors."""
    filename = part.get("filename", "")
    body     = part.get("body", {})
    att_id   = body.get("attachmentId")

    if filename and att_id:
        out.append({
            "filename":      filename,
            "attachment_id": att_id,
            "mime_type":     part.get("mimeType", "application/octet-stream"),
            "size":          body.get("size", 0),
        })

    for sub in part.get("parts", []):
        _walk_parts(sub, out)


def download_attachment(gmail_service, message_id: str, attachment_id: str) -> bytes:
    """Download and decode a single Gmail attachment."""
    try:
        att = gmail_service.users().messages().attachments().get(
            userId="me", messageId=message_id, id=attachment_id
        ).execute()
    except Exception as e:
        _handle_api_error(e, context=f"downloading attachment {attachment_id}")

    data = att.get("data", "")
    return base64.urlsafe_b64decode(data.encode("utf-8"))


# ── Google Drive helpers ──────────────────────────────────────────────────────
def list_existing_filenames_in_folder(drive_service, folder_id: str) -> set[str]:
    """Return the set of filenames already present in the Drive folder."""
    existing = set()
    page_token = None

    while True:
        try:
            resp = drive_service.files().list(
                q=f"'{folder_id}' in parents and trashed = false",
                fields="nextPageToken, files(name)",
                pageSize=1000,
                pageToken=page_token,
            ).execute()
        except Exception as e:
            _handle_api_error(e, context="listing Drive folder contents")

        for f in resp.get("files", []):
            existing.add(f["name"])

        page_token = resp.get("nextPageToken")
        if not page_token:
            break

    return existing


def upload_file_to_drive(
    drive_service,
    folder_id: str,
    filename: str,
    data: bytes,
    mime_type: str = "application/octet-stream",
) -> str:
    """
    Upload `data` as `filename` into the Drive folder.
    Returns the new file's Drive ID.
    """
    from googleapiclient.http import MediaIoBaseUpload

    file_metadata = {
        "name": filename,
        "parents": [folder_id],
    }
    media = MediaIoBaseUpload(
        io.BytesIO(data),
        mimetype=mime_type,
        resumable=len(data) > 5 * 1024 * 1024,  # resumable upload for files > 5 MB
    )

    try:
        created = drive_service.files().create(
            body=file_metadata,
            media_body=media,
            fields="id, name",
        ).execute()
    except Exception as e:
        _handle_api_error(e, context=f"uploading '{filename}' to Drive")

    return created.get("id", "")


# ── Error handler ─────────────────────────────────────────────────────────────
def _handle_api_error(exc, context: str = ""):
    """
    Inspect Google API errors and surface scope / permission problems clearly.
    """
    msg = str(exc)

    # HttpError from googleapiclient
    try:
        from googleapiclient.errors import HttpError
        if isinstance(exc, HttpError):
            status = exc.resp.status
            reason = exc.reason if hasattr(exc, "reason") else msg

            if status == 401:
                die(
                    f"AUTH ERROR ({context}): 401 Unauthorized. "
                    "The access token is invalid or expired and could not be refreshed. "
                    "Re-authorise the account through your OAuth flow."
                )
            if status == 403:
                if "insufficientPermissions" in msg or "scope" in msg.lower():
                    die(
                        f"SCOPE ERROR ({context}): 403 Forbidden — insufficient permissions.\n"
                        "The refresh token does not have the scope needed for this operation.\n"
                        "Fix:\n"
                        "  1. Go to Google Cloud Console → APIs & Services → OAuth consent screen\n"
                        "  2. Ensure the following scopes are added and the app is published\n"
                        "     (or the account is a test user if the app is in test mode):\n"
                        "       • https://www.googleapis.com/auth/gmail.readonly\n"
                        "       • https://www.googleapis.com/auth/drive\n"
                        "  3. Log in again as recruitments@flame.edu.in through the app\n"
                        "     so a fresh token with the correct scopes is stored in app.users."
                    )
                die(f"PERMISSION ERROR ({context}): 403 {reason}")
            if status == 404:
                die(
                    f"NOT FOUND ({context}): 404. "
                    f"Drive folder '{DRIVE_FOLDER_ID}' may not exist or is not shared "
                    "with this account."
                )
    except ImportError:
        pass

    # Re-raise as fatal
    die(f"API error ({context}): {exc}")


# ── Main ──────────────────────────────────────────────────────────────────────
def main():
    log("=" * 60)
    log("Recruitment Attachments → Google Drive")
    log(f"  Gmail account : {GMAIL_USER_EMAIL}")
    log(f"  Subject filter: {SEARCH_SUBJECT!r}")
    log(f"  Drive folder  : {DRIVE_FOLDER_ID}")
    log("=" * 60)

    # 1. Get credentials from DB
    refresh_token = get_refresh_token_from_db()
    creds = build_credentials(refresh_token)

    # 2. Build API clients
    try:
        from googleapiclient.discovery import build as gapi_build
    except ImportError:
        die("google-api-python-client not installed. "
            "Run: pip install google-api-python-client")

    gmail_service = gapi_build("gmail", "v1", credentials=creds, cache_discovery=False)
    drive_service = gapi_build("drive", "v3", credentials=creds, cache_discovery=False)
    log("Google API clients built successfully.")

    # 3. Pre-fetch existing filenames in Drive folder (to skip duplicates)
    existing_in_drive: set[str] = set()
    if SKIP_DUPLICATES:
        log(f"Scanning Drive folder for existing files…")
        existing_in_drive = list_existing_filenames_in_folder(drive_service, DRIVE_FOLDER_ID)
        log(f"  {len(existing_in_drive)} file(s) already in folder.")

    # 4. Fetch all matching Gmail messages
    messages = fetch_all_matching_messages(gmail_service)
    if not messages:
        log("No matching emails found. Nothing to do.")
        return

    # 5. Process each message
    total_uploaded  = 0
    total_skipped   = 0
    total_errors    = 0

    for idx, stub in enumerate(messages, start=1):
        message_id = stub["id"]
        log(f"\n[{idx}/{len(messages)}] Processing message {message_id}…")

        try:
            attachments, subject, date, from_ = get_all_attachments_in_message(
                gmail_service, message_id
            )
        except SystemExit:
            raise  # propagate fatal scope/auth errors
        except Exception as e:
            log(f"  ERROR fetching message details: {e}")
            total_errors += 1
            continue

        if not attachments:
            log("  No attachments found in this message, skipping.")
            continue

        log(f"  Subject : {subject!r}")
        log(f"  From    : {from_!r}")
        log(f"  Date    : {date!r}")
        log(f"  Attachments ({len(attachments)}): "
            + ", ".join(a["filename"] for a in attachments))

        for att in attachments:
            filename  = att["filename"]
            att_id    = att["attachment_id"]
            mime_type = att["mime_type"] or "application/octet-stream"

            # Build a unique filename: prepend message_id prefix to avoid collisions
            # when two applicants send identically named files (e.g. "CV.pdf")
            safe_filename = f"{message_id[:8]}_{filename}"

            if SKIP_DUPLICATES and safe_filename in existing_in_drive:
                log(f"    ↩ SKIP  {safe_filename!r} (already in Drive)")
                total_skipped += 1
                continue

            # Download
            try:
                data = download_attachment(gmail_service, message_id, att_id)
            except SystemExit:
                raise
            except Exception as e:
                log(f"    ERROR downloading {filename!r}: {e}")
                total_errors += 1
                continue

            # Upload
            try:
                drive_id = upload_file_to_drive(
                    drive_service, DRIVE_FOLDER_ID, safe_filename, data, mime_type
                )
                log(f"    ✓ UPLOADED {safe_filename!r} → Drive ID {drive_id} "
                    f"({len(data):,} bytes)")
                existing_in_drive.add(safe_filename)  # mark as present for this run
                total_uploaded += 1
            except SystemExit:
                raise
            except Exception as e:
                log(f"    ERROR uploading {filename!r}: {e}")
                total_errors += 1

    # 6. Summary
    log("\n" + "=" * 60)
    log(f"Run complete.")
    log(f"  Uploaded : {total_uploaded}")
    log(f"  Skipped  : {total_skipped}  (already existed in Drive)")
    log(f"  Errors   : {total_errors}")
    log("=" * 60)


if __name__ == "__main__":
    main()