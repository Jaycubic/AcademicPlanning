#!/usr/bin/env bash
# Live Tetragon events for PM2 apps / acp-* containers.
#   sudo bash ops/security/tetra-pm2.sh ACPserver     # everything ACPserver and its children do
#   sudo bash ops/security/tetra-pm2.sh --all         # every PM2 app, labelled
#   sudo bash ops/security/tetra-pm2.sh --alerts      # only suspicious events (same as alerts.log)
set -euo pipefail
case "${1:---alerts}" in
  --all) ARGS=(--all) ;; --alerts) ARGS=() ;; *) ARGS=(--app "$1") ;;
esac
tail -n 2000 -F /var/log/tetragon/tetragon.log \
  | ACP_APP_USER="${SUDO_USER:-jofrey}" python3 /usr/local/lib/acp-security/tetra_pm2.py "${ARGS[@]}"
