#!/usr/bin/env bash
# Install Port Guard: every 15 min, closes ufw openings nothing has listened on for 24 h (maximum).
#   sudo bash ops/security/portguard/install-portguard.sh
# After install:  sudo portguard status | open 8080 --for 2h | keep 8443 | close 5173
# Settings: /etc/portguard/config (GRACE_HOURS<=24, MODE=enforce|report), never-close list: /etc/portguard/keep
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)

install -D -o root -g root -m 0755 "$HERE/portguard.py" /usr/local/lib/portguard/portguard.py
ln -sf /usr/local/lib/portguard/portguard.py /usr/local/sbin/portguard
install -d -m 0755 /etc/portguard /var/lib/portguard

# Rewritten on every install so an old 7-day setting cannot survive.
cat > /etc/portguard/config <<'EOF'
# Hours a ufw ALLOW rule may have no listener before Port Guard deletes it (1-24; above 24 is treated as 24)
GRACE_HOURS=24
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
Description=Run Port Guard every 15 minutes
[Timer]
OnBootSec=15min
OnCalendar=*:0/15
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
echo "== first look (an unused rule starts a 24 h clock now; it closes tomorrow unless something listens on it)"
/usr/local/sbin/portguard status
echo; systemctl list-timers portguard.timer --no-pager | head -2
