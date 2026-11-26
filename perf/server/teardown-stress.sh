#!/usr/bin/env bash
# Stop and remove the stress-test instance. Databases are kept unless --drop-dbs is given.
set -euo pipefail
pm2 delete ACPstress ACPstress-redis >/dev/null 2>&1 || true
pm2 save --force >/dev/null 2>&1 || true
if [ "${1:-}" = "--drop-dbs" ]; then
  cd /opt/View/AcademicPlanning/server
  PGPASSWORD="$(grep -E '^DBP_PASSWORD=' .env | cut -d= -f2- | tr -d '\r"')" \
    dropdb -h localhost -U jofrey --if-exists academicplanning2
  echo "academicplanning2 dropped (studenttracking2: drop it in MySQL if no longer needed)"
fi
echo "stress instance removed"
