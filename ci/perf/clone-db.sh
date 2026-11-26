#!/usr/bin/env bash
# ci/perf/clone-db.sh - create / refresh the CLONE database used for ALL performance, stress, ZAP and UI testing.
#
# The source database is only READ (pg_dump takes one consistent snapshot and holds no write locks).
# The clone is a separate database in the same cluster by default, or a file you can restore anywhere.
#
#   ci/perf/clone-db.sh                      # createdb academicplanning_perf and restore a snapshot into it
#   ci/perf/clone-db.sh --recreate           # drop + recreate the clone (only ever drops a *_perf database)
#   ci/perf/clone-db.sh --dump-file /tmp/acp.dump   # write the snapshot to a file instead (restore on another host)
#   SRC_DB=academicplanning TARGET_DB=academicplanning_perf  (defaults)
#
# SAFETY
#   * TARGET_DB must end in "_perf" (anything else is refused, so production cannot be dropped/overwritten)
#   * SRC_DB must differ from TARGET_DB
#   * the dump runs under nice/ionice so it does not starve the other apps on the shared host
set -euo pipefail

SRC_DB="${SRC_DB:-academicplanning}"
TARGET_DB="${TARGET_DB:-academicplanning_perf}"
RECREATE=0
DUMP_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --recreate) RECREATE=1 ;;
    --dump-file) DUMP_FILE="${2:?path required}"; shift ;;
    *) echo "unknown option $1" >&2; exit 64 ;;
  esac
  shift
done

case "$TARGET_DB" in *_perf) ;; *) echo "REFUSING: TARGET_DB must end in _perf (got $TARGET_DB)" >&2; exit 2 ;; esac
[ "$SRC_DB" != "$TARGET_DB" ] || { echo "REFUSING: source and target are the same" >&2; exit 2; }

PSQL=(psql -v ON_ERROR_STOP=1 -X -q)
LOW=(nice -n 19); command -v ionice >/dev/null 2>&1 && LOW=(ionice -c3 nice -n 19)

if [ -n "$DUMP_FILE" ]; then
  echo ">> dumping $SRC_DB -> $DUMP_FILE (read-only snapshot)"
  "${LOW[@]}" pg_dump --format=custom --no-owner --no-privileges --compress=6 --file "$DUMP_FILE" "$SRC_DB"
  ls -lh "$DUMP_FILE"
  echo "restore elsewhere with:  createdb ${TARGET_DB}; pg_restore --no-owner -d ${TARGET_DB} $DUMP_FILE"
  exit 0
fi

exists=$("${PSQL[@]}" -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='${TARGET_DB}'")
if [ "$exists" = "1" ]; then
  if [ "$RECREATE" != "1" ]; then echo "clone ${TARGET_DB} already exists (use --recreate to rebuild it)"; exit 3; fi
  echo ">> dropping existing clone ${TARGET_DB}"
  "${PSQL[@]}" -d postgres -c "DROP DATABASE \"${TARGET_DB}\" WITH (FORCE)"
fi

echo ">> creating ${TARGET_DB}"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE \"${TARGET_DB}\""
echo ">> copying ${SRC_DB} -> ${TARGET_DB} (read-only snapshot, low priority)"
"${LOW[@]}" pg_dump --format=custom --no-owner --no-privileges "$SRC_DB" | pg_restore --no-owner --exit-on-error -d "$TARGET_DB"

echo ">> parity check (exact row counts, schema app)"
tables=$("${PSQL[@]}" -d "$SRC_DB" -Atc "SELECT quote_ident(schemaname)||'.'||quote_ident(tablename) FROM pg_tables WHERE schemaname='app' ORDER BY 1")
bad=0
for t in $tables; do
  a=$("${PSQL[@]}" -d "$SRC_DB" -Atc "SELECT count(*) FROM $t")
  b=$("${PSQL[@]}" -d "$TARGET_DB" -Atc "SELECT count(*) FROM $t")
  if [ "$a" != "$b" ]; then echo "MISMATCH $t source=$a clone=$b"; bad=1; fi
done
"${PSQL[@]}" -d "$TARGET_DB" -c "ANALYZE"
[ "$bad" = "0" ] && echo ">> OK: $(echo "$tables" | wc -w) tables match; ${TARGET_DB} is ready" || { echo ">> PARITY FAILED" >&2; exit 1; }
