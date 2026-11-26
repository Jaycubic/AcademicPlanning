#!/usr/bin/env python3
"""
export_essl_to_postgres.py

Inspect given SQL Server views, find referenced base tables and FK relationships,
and emit a PostgreSQL DDL file (export_to_postgres.sql) with CREATE TABLE statements
and FOREIGN KEY constraints.

Usage:
  python export_essl_to_postgres.py

Requirements:
  pip install pandas sqlalchemy pyodbc

Adjust MSSQL_URL, VIEWS, OUTPUT_FILE as needed.
"""
import os
import re
import sys
import traceback
from datetime import datetime

import pandas as pd
import sqlalchemy
from sqlalchemy import text

# ---------- Configuration ----------
MSSQL_URL = (
    "mssql+pyodbc://essl:essl@192.168.3.22:1433/etimetracklite1?"
    "driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes"
)

VIEWS = ["SportsAtt_DeviceLog1Part1", "SportsAtt_DeviceLog1Part2"]
OUTPUT_FILE = "export_to_postgres.sql"
SAMPLE_ROWS = 3  # not required for DDL, but shown in report

# Map SQL Server types -> PostgreSQL types (basic mapping)
TYPE_MAP = {
    # character
    'nvarchar': 'text',   # if you want fixed length use varchar(n)
    'varchar': 'varchar',
    'nchar': 'char',
    'char': 'char',
    'text': 'text',
    'ntext': 'text',
    # numeric
    'int': 'integer',
    'bigint': 'bigint',
    'smallint': 'smallint',
    'tinyint': 'smallint',
    'bit': 'boolean',
    'decimal': 'numeric',
    'numeric': 'numeric',
    'money': 'numeric(19,4)',
    'smallmoney': 'numeric(10,4)',
    'float': 'double precision',
    'real': 'real',
    # date / time
    'datetime': 'timestamp',
    'datetime2': 'timestamp',
    'smalldatetime': 'timestamp',
    'date': 'date',
    'time': 'time',
    'datetimeoffset': 'timestamptz',
    # binary / blob
    'varbinary': 'bytea',
    'binary': 'bytea',
    'image': 'bytea',
    # other
    'uniqueidentifier': 'uuid',
    'sql_variant': 'text',
    # add more mappings as needed
}

# ------------------------------------------------

def log(msg):
    print(f"{datetime.now().isoformat()}  {msg}")

def map_type(ms_type, char_max_len):
    """
    Map SQL Server data type to PostgreSQL. Returns string for column DDL.
    """
    t = ms_type.lower()
    base = TYPE_MAP.get(t)
    if base is None:
        # unknown type: keep as text and warn
        return "text /* unknown: {} */".format(ms_type)
    # special handling for varchar/nvarchar with length
    if t in ('varchar', 'nvarchar'):
        if char_max_len is None or char_max_len == -1:
            # -1 indicates MAX in SQL Server -> map to text
            return "text"
        try:
            n = int(char_max_len)
            # choose varchar(n) for reasonable lengths, otherwise text
            if n <= 1000:
                return f"varchar({n})"
            return "text"
        except Exception:
            return base
    if t in ('char', 'nchar'):
        if char_max_len is None:
            return base
        try:
            n = int(char_max_len)
            return f"{base}({n})"
        except Exception:
            return base
    return base

# --- Metadata queries ----------------------------------------------------

def get_view_columns(conn, view_name):
    qry = text("""
    SELECT ORDINAL_POSITION AS ordinal,
           COLUMN_NAME AS column_name,
           DATA_TYPE AS data_type,
           CHARACTER_MAXIMUM_LENGTH AS max_length,
           IS_NULLABLE AS is_nullable
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = :view_name
      AND TABLE_SCHEMA = COALESCE(SCHEMA_NAME(), 'dbo') -- fallback
    ORDER BY ORDINAL_POSITION
    """)
    try:
        return pd.read_sql_query(qry, conn, params={"view_name": view_name})
    except Exception:
        # try without schema filter
        qry2 = text("""
        SELECT ORDINAL_POSITION AS ordinal,
               COLUMN_NAME AS column_name,
               DATA_TYPE AS data_type,
               CHARACTER_MAXIMUM_LENGTH AS max_length,
               IS_NULLABLE AS is_nullable
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = :view_name
        ORDER BY ORDINAL_POSITION
        """)
        return pd.read_sql_query(qry2, conn, params={"view_name": view_name})

def get_view_table_usage(conn, view_name):
    """
    Returns list of referenced tables (schema.table) from INFORMATION_SCHEMA.VIEW_TABLE_USAGE
    """
    qry = text("""
      SELECT TABLE_SCHEMA, TABLE_NAME
      FROM INFORMATION_SCHEMA.VIEW_TABLE_USAGE
      WHERE VIEW_NAME = :view_name
    """)
    try:
        df = pd.read_sql_query(qry, conn, params={"view_name": view_name})
        return [(row['TABLE_SCHEMA'] if row['TABLE_SCHEMA'] else 'dbo', row['TABLE_NAME']) for _, row in df.iterrows()]
    except Exception:
        return []

def get_dependencies_via_sys(conn, full_view_name):
    """
    Fallback: use sys.sql_expression_dependencies or sys.dm_sql_referenced_entities to get referenced entities.
    full_view_name may be 'schema.viewname' or 'viewname'.
    Returns list of (schema, name) tuples for referenced tables.
    """
    results = []
    # First normalize: split schema/view
    if '.' in full_view_name:
        schema, view = full_view_name.split('.', 1)
    else:
        schema = 'dbo'
        view = full_view_name
    # Try dm_sql_referenced_entities
    try:
        qry = text("SELECT referenced_schema_name, referenced_entity_name, referenced_minor_name, referenced_class_desc "
                   "FROM sys.dm_sql_referenced_entities(:objname, 'OBJECT')")
        # object name must be schema.object
        objname = f"{schema}.{view}"
        df = pd.read_sql_query(qry, conn, params={"objname": objname})
        for _, r in df.iterrows():
            # referenced_class_desc e.g., OBJECT_OR_COLUMN
            if r['referenced_entity_name'] is not None:
                results.append((r['referenced_schema_name'] if r['referenced_schema_name'] else 'dbo', r['referenced_entity_name']))
    except Exception:
        # try sys.sql_expression_dependencies joined with sys.objects
        try:
            qry2 = text("""
            SELECT
              OBJECT_SCHEMA_NAME(d.referencing_id) AS ref_schema,
              OBJECT_NAME(d.referencing_id) AS ref_name,
              d.referenced_schema_name,
              d.referenced_entity_name
            FROM sys.sql_expression_dependencies d
            WHERE OBJECT_SCHEMA_NAME(d.referencing_id) = :schema AND OBJECT_NAME(d.referencing_id) = :view
            """)
            df2 = pd.read_sql_query(qry2, conn, params={"schema": schema, "view": view})
            for _, r in df2.iterrows():
                if r['referenced_entity_name'] is not None:
                    results.append((r['referenced_schema_name'] if r['referenced_schema_name'] else 'dbo', r['referenced_entity_name']))
        except Exception:
            pass
    # dedupe
    uniq = []
    for s,n in results:
        if (s,n) not in uniq:
            uniq.append((s,n))
    return uniq

def get_table_columns(conn, schema, table):
    qry = text("""
    SELECT ORDINAL_POSITION AS ordinal,
           COLUMN_NAME AS column_name,
           DATA_TYPE AS data_type,
           CHARACTER_MAXIMUM_LENGTH AS max_length,
           IS_NULLABLE AS is_nullable
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = :table AND TABLE_SCHEMA = :schema
    ORDER BY ORDINAL_POSITION
    """)
    try:
        df = pd.read_sql_query(qry, conn, params={"table": table, "schema": schema})
        return df
    except Exception:
        return pd.DataFrame()

def get_foreign_keys(conn):
    """
    Returns list of foreign key definitions:
      [{
        'fk_name': ..., 'src_schema':..., 'src_table':..., 'src_col':...,
        'tgt_schema':..., 'tgt_table':..., 'tgt_col':..., 'ordinal':...
      }, ...]
    Uses sys.foreign_keys and sys.foreign_key_columns.
    """
    qry = text("""
    SELECT
      fk.name AS fk_name,
      sch_src.name AS src_schema,
      tab_src.name AS src_table,
      col_src.name AS src_column,
      sch_tgt.name AS tgt_schema,
      tab_tgt.name AS tgt_table,
      col_tgt.name AS tgt_column,
      fkc.constraint_column_id AS ordinal
    FROM sys.foreign_keys fk
    INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
    INNER JOIN sys.tables tab_src ON fkc.parent_object_id = tab_src.object_id
    INNER JOIN sys.schemas sch_src ON tab_src.schema_id = sch_src.schema_id
    INNER JOIN sys.columns col_src ON fkc.parent_object_id = col_src.object_id AND fkc.parent_column_id = col_src.column_id
    INNER JOIN sys.tables tab_tgt ON fkc.referenced_object_id = tab_tgt.object_id
    INNER JOIN sys.schemas sch_tgt ON tab_tgt.schema_id = sch_tgt.schema_id
    INNER JOIN sys.columns col_tgt ON fkc.referenced_object_id = col_tgt.object_id AND fkc.referenced_column_id = col_tgt.column_id
    ORDER BY fk.name, fkc.constraint_column_id
    """)
    try:
        df = pd.read_sql_query(qry, conn)
        fks = []
        for fkname, group in df.groupby('fk_name'):
            rows = group.sort_values('ordinal').to_dict('records')
            # gather columns lists per fk
            src_cols = [r['src_column'] for r in rows]
            tgt_cols = [r['tgt_column'] for r in rows]
            first = rows[0]
            fks.append({
                'fk_name': fkname,
                'src_schema': first['src_schema'],
                'src_table': first['src_table'],
                'src_cols': src_cols,
                'tgt_schema': first['tgt_schema'],
                'tgt_table': first['tgt_table'],
                'tgt_cols': tgt_cols
            })
        return fks
    except Exception:
        log("Could not enumerate foreign keys.", )
        traceback.print_exc()
        return []

# --- Generate PostgreSQL DDL ----------------------------------------------

def generate_create_table(schema, table, columns_df):
    """
    columns_df expected columns: column_name, data_type, max_length, is_nullable
    Returns CREATE TABLE statement as string.
    """
    lines = []
    full_name = f"{schema}_{table}"  # avoid schema target in PostgreSQL for simplicity; user can edit
    lines.append(f"-- Source: {schema}.{table}")
    lines.append(f"CREATE TABLE IF NOT EXISTS {full_name} (")
    col_lines = []
    for _, r in columns_df.iterrows():
        cname = r['column_name']
        dtype = r['data_type']
        mlen = r['max_length']
        is_null = r['is_nullable']
        mapped = map_type(dtype, mlen)
        nullfrag = "NOT NULL" if str(is_null).upper() == 'NO' else ""
        # sanitize column name
        col_lines.append(f"  \"{cname}\" {mapped} {nullfrag}".rstrip())
    lines.append(",\n".join(col_lines))
    lines.append(");\n")
    return "\n".join(lines)

def generate_fk_statement(fk):
    src_full = f"{fk['src_schema']}_{fk['src_table']}"
    tgt_full = f"{fk['tgt_schema']}_{fk['tgt_table']}"
    src_cols = ", ".join([f"\"{c}\"" for c in fk['src_cols']])
    tgt_cols = ", ".join([f"\"{c}\"" for c in fk['tgt_cols']])
    fk_name = fk['fk_name']
    stmt = (f"ALTER TABLE {src_full} ADD CONSTRAINT \"{fk_name}\" "
            f"FOREIGN KEY ({src_cols}) REFERENCES {tgt_full} ({tgt_cols});\n")
    return stmt

# --- Main orchestration --------------------------------------------

def main():
    log("Start export_essl_to_postgres")
    try:
        engine = sqlalchemy.create_engine(MSSQL_URL, fast_executemany=True)
    except Exception:
        log("Could not create SQLAlchemy engine:")
        traceback.print_exc()
        return

    with engine.connect() as conn:
        # 1) For each view, find referenced tables
        all_tables = []  # list of (schema, table)
        view_to_tables = {}
        for v in VIEWS:
            log(f"Processing view: {v}")
            # try INFORMATION_SCHEMA.VIEW_TABLE_USAGE
            used = get_view_table_usage(conn, v)
            if not used:
                log(f"  view_table_usage empty for {v}, trying sys dependencies")
                used = get_dependencies_via_sys(conn, v)
            if not used:
                log(f"  Could not find referenced tables for view {v}. It may be composed of expressions or other views.")
            else:
                log(f"  Referenced base tables: {used}")
                for s,t in used:
                    if (s,t) not in all_tables:
                        all_tables.append((s,t))
            view_to_tables[v] = used

        # 2) Collect columns for each base table
        table_columns = {}
        for schema, table in all_tables:
            log(f"Fetching columns for {schema}.{table}")
            dfcols = get_table_columns(conn, schema, table)
            if dfcols.empty:
                log(f"  WARNING: no columns found for {schema}.{table} (permission issue or object type?)")
            table_columns[(schema, table)] = dfcols

        # 3) Collect foreign keys among all tables in the DB (we will filter later)
        log("Fetching foreign key metadata from database")
        fks = get_foreign_keys(conn)
        log(f"Total foreign keys discovered in DB: {len(fks)}")

        # 4) Filter FKs to the ones that reference our tables (or among them)
        relevant_fks = []
        candidate_table_set = set(all_tables)
        for fk in fks:
            src = (fk['src_schema'], fk['src_table'])
            tgt = (fk['tgt_schema'], fk['tgt_table'])
            if src in candidate_table_set or tgt in candidate_table_set:
                relevant_fks.append(fk)
        log(f"Relevant foreign keys relating to referenced tables: {len(relevant_fks)}")

        # 5) Build DDL
        ddl_lines = [
            "-- PostgreSQL DDL generated by export_essl_to_postgres.py",
            f"-- Generated at {datetime.now().isoformat()}",
            "-- NOTE: Schema and type mappings are approximate. Verify before applying to production.",
            ""
        ]
        created = set()
        for schema, table in all_tables:
            key = (schema, table)
            if key in created:
                continue
            cols_df = table_columns.get(key, pd.DataFrame())
            if cols_df.empty:
                # As fallback, try to get sample from view and build columns from that
                log(f"  No column metadata for table {schema}.{table} — attempting to infer from view columns or sample")
                # skip creating table if no metadata
                continue
            ddl_lines.append(generate_create_table(schema, table, cols_df))
            created.add(key)

        # Add FK statements
        if relevant_fks:
            ddl_lines.append("\n-- Foreign key constraints\n")
            for fk in relevant_fks:
                ddl_lines.append(generate_fk_statement(fk))

        # Write to file
        with open(OUTPUT_FILE, "w", encoding="utf8") as f:
            f.write("\n".join(ddl_lines))

        # 6) Show small report + sample rows for user verification
        log(f"Written output DDL to: {os.path.abspath(OUTPUT_FILE)}")
        log("Summary of tables exported:")
        for schema, table in all_tables:
            key = (schema, table)
            dfcols = table_columns.get(key)
            if dfcols is None or dfcols.empty:
                log(f"  - {schema}.{table}  (no column metadata)")
            else:
                colcount = len(dfcols)
                log(f"  - {schema}.{table}  columns={colcount}")
                # show sample values for first few columns from SELECT TOP
                try:
                    sample_q = text(f"SELECT TOP (:n) * FROM [{schema}].[{table}]")
                    sample = pd.read_sql_query(sample_q, conn, params={"n": SAMPLE_ROWS})
                    if not sample.empty:
                        log("    sample row(s):")
                        # print to_string but keep it short
                        s = sample.head(3).to_string(index=False, max_colwidth=60)
                        log(s)
                except Exception:
                    pass

    log("Export complete. Review the generated SQL file and adapt types/constraints as needed.")

if __name__ == "__main__":
    main()
