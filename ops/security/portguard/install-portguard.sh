#!/usr/bin/env bash
# Install Port Guard: hourly check that closes ufw openings nothing has listened on for GRACE_DAYS.
#   sudo bash ops/security/portguard/install-portguard.sh
# After install:  sudo portguard status | open 8080 --for 2h | keep 8443 | close 5173
# Settings: /etc/portguard/config (GRACE_DAYS=7, MODE=enforce|report), never-close list: /etc/portguard/keep
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)

install -D -o root -g root -m 0755 "$HERE/portguard.py" /usr/local/lib/portguard/portguard.py
ln -sf /usr/local/lib/portguard/portguard.py /usr/local/sbin/portguard
install -d -m 0755 /etc/portguard /var/lib/portguard

[ -f /etc/portguard/config ] || cat > /etc/portguard/config <<'EOF'
# Days a ufw ALLOW rule may have no listener before Port Guard deletes it (checked hourly)
GRACE_DAYS=7
# enforce = delete rules; report = only list them (sudo portguard status, login message)
MODE=enforce
EOF
[ -f /etc/portguard/keep ] || cat > /etc/portguard/keep <<'EOF'
# Ports Port Guard never closes, one per line (22 is always kept)
22
EOF

cat > /etc/systemd/system/portguard.service <<'EOF'
[Unit]
Description=Port Guard - close unused ufw openings
After=network-online.target ufw.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/portguard run --apply
Nice=10
EOF
cat > /etc/systemd/system/portguard.timer <<'EOF'
[Unit]
Description=Run Port Guard hourly
[Timer]
OnBootSec=15min
OnCalendar=hourly
Persistent=true
[Install]
WantedBy=timers.target
EOF

# Login message: what is unused and when it closes (reads the last summary, does not run ufw)
cat > /etc/update-motd.d/99-portguard <<'EOF'
#!/bin/sh
[ -r /var/lib/portguard/summary.txt ] && cat /var/lib/portguard/summary.txt
exit 0
EOF
chmod 0755 /etc/update-motd.d/99-portguard

touch /var/log/portguard.log; chmod 0640 /var/log/portguard.log; chown root:adm /var/log/portguard.log
cat > /etc/logrotate.d/portguard <<'EOF'
/var/log/portguard.log {
  monthly
  rotate 12
  compress
  missingok
  notifempty
  create 0640 root adm
}
EOF

systemctl daemon-reload
systemctl enable --now portguard.timer
echo "== first look (nothing is closed on the first day: every unused rule starts a ${GRACE_DAYS:-7}-day clock)"
/usr/local/sbin/portguard status
echo; systemctl list-timers portguard.timer --no-pager | head -2
