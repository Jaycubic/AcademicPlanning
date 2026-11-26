#!/usr/bin/env python3
"""Quick script to check actual column names in ESSL tables."""
import sqlalchemy
import pandas as pd

mssql_url = (
    "mssql+pyodbc://essl:essl@192.168.3.22:1433/etimetracklite1?"
    "driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes"
)
engine = sqlalchemy.create_engine(mssql_url)

tables = ['SportsStudentScheduleandDate', 'SportsAtt_DeviceLog1Part1']

for table in tables:
    print(f"\n{'='*60}")
    print(f"Columns in [dbo].[{table}]:")
    print(f"{'='*60}")
    query = f"""
    SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = '{table}'
    ORDER BY ORDINAL_POSITION
    """
    df = pd.read_sql_query(query, engine)
    for _, row in df.iterrows():
        max_len = f"({row['CHARACTER_MAXIMUM_LENGTH']})" if pd.notna(row['CHARACTER_MAXIMUM_LENGTH']) else ""
        print(f"  {row['COLUMN_NAME']:30s} {row['DATA_TYPE']}{max_len}")

engine.dispose()
print("\nDone.")
