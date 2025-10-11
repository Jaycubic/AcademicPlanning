#!/usr/bin/env python3
"""
studentImport.py

Continuous server for importing students major/minor data from Google Sheets on demand.
- Exposes a Flask endpoint /import on port 8060 to trigger the import.
- Uses refresh token from users table for the specified email.
- Accesses the specified Google Sheet, validates columns, truncates DB table, and inserts records.
- Requires env vars: DATABASE_URL or DBP_USER/DBP_PASS/DBP_HOST/DBP_PORT/DBP_NAME, DB_DIALECT=postgresql,
  GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_USER_EMAIL, SHEET_ID.
- Assumes sheet has headers in first row, data starting from second row.
- Validates required columns and non-null fields.
"""
import os
import sys
from urllib.parse import quote_plus

import pandas as pd
from dotenv import load_dotenv
from flask import Flask, jsonify
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.exc import SQLAlchemyError
import json

# load .env (ENV_PATH optional)
env_path = os.getenv("ENV_PATH", ".env")
load_dotenv(env_path)

# ---- config from env ----
DATABASE_URL = os.getenv("DATABASE_URL")
DB_DIALECT = os.getenv("DB_DIALECT", "postgresql")
DBP_USER = os.getenv("DBP_USER")
DBP_PASS = os.getenv("DBP_PASS") or os.getenv("DBP_PASSWORD")
DBP_HOST = os.getenv("DBP_HOST")
DBP_PORT = os.getenv("DBP_PORT")
DBP_NAME = os.getenv("DBP_NAME")

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")

GOOGLE_USER_EMAIL = os.getenv("GOOGLE_USER_EMAIL")
SHEET_ID = os.getenv("SHEET_ID")
DEBUG = os.getenv("DEBUG", "0") == "1"

USER_TABLE = os.getenv("USER_TABLE")  # explicit table name (e.g. Users)
USER_ID_COL = os.getenv("USER_ID_COL", "id")
USER_EMAIL_COL = os.getenv("USER_EMAIL_COL", "email")

STATUS_PORT = int(os.getenv("STATUS_PORT", 8060))

app = Flask(__name__)

def make_engine():
    if DATABASE_URL:
        return create_engine(DATABASE_URL)
    if not (DBP_USER and DBP_PASS is not None and DBP_HOST and DBP_PORT and DBP_NAME):
        raise RuntimeError("Database connection info not provided. Set DATABASE_URL or DBP_USER/DBP_PASS/DBP_HOST/DBP_PORT/DBP_NAME")
    dialect = DB_DIALECT.lower()
    if dialect.startswith("postgres"):
        url = f"postgresql+psycopg2://{DBP_USER}:{quote_plus(DBP_PASS)}@{DBP_HOST}:{DBP_PORT}/{DBP_NAME}"
    else:
        raise RuntimeError("Unsupported DB_DIALECT. Use 'postgresql'.")
    return create_engine(url, pool_pre_ping=True)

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
            if GOOGLE_USER_EMAIL and email_col:
                sql = text(f"SELECT {id_col or 'NULL'} as id, {email_col} as email, {refresh_col} as refresh_token, {access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date FROM \"{table_to_try}\" WHERE {email_col} = :em LIMIT 1")
                r = conn.execute(sql, {"em": GOOGLE_USER_EMAIL}).fetchone()
                rd = row_to_dict(r)
                if rd:
                    return rd
            sql = text(f"SELECT {id_col or 'NULL'} as id, {email_col or 'NULL'} as email, {refresh_col} as refresh_token, {access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date FROM \"{table_to_try}\" WHERE {refresh_col} IS NOT NULL ORDER BY {id_col or refresh_col} DESC LIMIT 1")
            r = conn.execute(sql).fetchone()
            rd = row_to_dict(r)
            if rd:
                return rd
        except SQLAlchemyError as e:
            if DEBUG:
                print("SQL error checking user row:", e)
            return None
    return None

def import_data():
    """
    Main import routine.
    Returns (True, message) on success, (False, error_message) on failure.
    """
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        return False, "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env"
    if not SHEET_ID:
        return False, "Missing SHEET_ID in env"

    # find user refresh token
    engine = make_engine()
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
        scopes=["https://www.googleapis.com/auth/spreadsheets"],
    )
    try:
        creds.refresh(Request())
    except Exception as e:
        return False, f"Failed to refresh credentials: {e}"

    service = build("sheets", "v4", credentials=creds, cache_discovery=False)
    try:
        # Assume default sheet (Sheet1), fetch all data
        result = service.spreadsheets().values().get(
            spreadsheetId=SHEET_ID,
            range="Sheet1!A:Z"  # Adjust if sheet name or range differs
        ).execute()
        values = result.get("values", [])
    except Exception as e:
        return False, f"Failed to fetch sheet data: {e}"

    if not values:
        return False, "No data found in the sheet"

    headers = values[0]
    required_columns = {'student_id', 'student_name', 'email', 'major', 'minor', 'degree', 'batch'}
    existing_columns = set(headers)
    missing_columns = required_columns - existing_columns
    if missing_columns:
        return False, f"The following required columns are missing: {', '.join(missing_columns)}. Please verify the sheet before proceeding with importing."

    data_rows = values[1:]
    if not data_rows:
        return False, "No records found in the sheet to import"

    # Validate non-null for required fields
    errors = []
    required_fields = {'student_id', 'student_name', 'email', 'batch'}
    for row_idx, row in enumerate(data_rows, start=2):  # 1-based, starting from row 2
        row_dict = dict(zip(headers, row + [None] * (len(headers) - len(row))))  # Pad short rows
        for field in required_fields:
            if not row_dict.get(field):
                errors.append(f"Row {row_idx}: Column \"{field}\" cannot be null. Please check your records before importing.")

    if errors:
        return False, "\n".join(errors)

    # Proceed to DB operations
    try:
        with engine.begin() as conn:
            # Truncate the table
            conn.execute(text("TRUNCATE TABLE app.studentsmajorminor RESTART IDENTITY"))

            # Insert rows
            for row in data_rows:
                row_dict = dict(zip(headers, row + [None] * (len(headers) - len(row))))
                # Ensure all columns are present, default to None if missing
                insert_data = {
                    'student_id': row_dict.get('student_id'),
                    'student_name': row_dict.get('student_name'),
                    'email': row_dict.get('email'),
                    'major': row_dict.get('major'),
                    'minor': row_dict.get('minor'),
                    'degree': row_dict.get('degree'),
                    'batch': row_dict.get('batch'),
                }
                sql = text("""
                    INSERT INTO app.studentsmajorminor (student_id, student_name, email, major, minor, degree, batch)
                    VALUES (:student_id, :student_name, :email, :major, :minor, :degree, :batch)
                """)
                conn.execute(sql, insert_data)

        return True, f"Successfully imported {len(data_rows)} records after truncating the table."
    except Exception as e:
        return False, f"Failed to truncate or insert into DB: {e}"

@app.route("/import", methods=["POST"])
def import_endpoint():
    ok, message = import_data()
    if ok:
        return jsonify({"success": True, "message": message})
    else:
        return jsonify({"success": False, "message": message}), 400

@app.route("/", methods=["GET"])
def index():
    return jsonify({"status": "running", "endpoint": "/import (POST) to trigger import"})

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "import":
        ok, message = import_data()
        print(json.dumps({"success": ok, "message": message}))
        sys.exit(0)
    else:
        app.run(host="0.0.0.0", port=STATUS_PORT)