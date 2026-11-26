#!/usr/bin/env bash
# Lightweight security baseline for the AcademicPlanning host (Ubuntu 22.04, small server).
#   sudo bash ops/security/install-baseline.sh --dry-run    # print what would change
#   sudo bash ops/security/install-baseline.sh              # apply (idempotent: safe to re-run)
# Options: --ssh-keys-only  also disable SSH password logins (only if every admin uses SSH keys)
#
# Installs/configures, nothing heavy:
#   Tetragon (eBPF runtime visibility, observe-only policies) + PM2-aware alert log
#   fail2ban (sshd), kernel sysctl hardening, sshd hardening drop-in, unattended security upgrades,
#   needrestart in list-only mode (never auto-restarts the databases), lynis (on-demand audit),
#   podman (rootless) + uidmap/slirp4netns/fuse-overlayfs, linger + cgroup delegation for the app user.
# Leaves alone: ufw rules (prints them), Redis/Postgres/MySQL config, other apps.
set -euo pipefail
DRY=0; KEYS_ONLY=0
for a in "$@"; do case "$a" in --dry-run) DRY=1 ;; --ssh-keys-only) KEYS_ONLY=1 ;; *) echo "unknown option $a"; exit 2 ;; esac; done
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
APP_USER=${SUDO_USER:-jofrey}
HERE=$(cd "$(dirname "$0")" && pwd)
TETRAGON_VERSION=v1.8.0
TETRAGON_SHA256=e88691c5f05a2a61aba58974a080603050b924c7f13ecc06f3d05172feb05f59
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l

say() { printf '\n== %s\n' "$*"; }
run() { if [ $DRY = 1 ]; then echo "+ $*"; else "$@"; fi; }
put() {  # put <path> <mode> <<content   (writes only when content differs)
  local f=$1 mode=$2 tmp; tmp=$(mktemp); cat > "$tmp"
  if [ -f "$f" ] && cmp -s "$tmp" "$f"; then rm -f "$tmp"; return 0; fi
  if [ $DRY = 1 ]; then echo "+ write $f"; sed 's/^/    /' "$tmp"; rm -f "$tmp"; return 0; fi
  install -D -m "$mode" "$tmp" "$f"; rm -f "$tmp"; echo "wrote $f"
}

say "packages"
run apt-get update -qq
run apt-get install -y -qq fail2ban lynis needrestart jq acl unattended-upgrades \
    podman uidmap slirp4netns fuse-overlayfs catatonit

say "needrestart: list only (upgrades must never bounce Postgres/MySQL/Redis on their own)"
put /etc/needrestart/conf.d/90-acp.conf 0644 <<'EOF'
$nrconf{restart} = 'l';
EOF

say "unattended security upgrades"
put /etc/apt/apt.conf.d/20auto-upgrades 0644 <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

say "kernel hardening (sysctl)"
put /etc/sysctl.d/90-acp-hardening.conf 0644 <<'EOF'
# Hide kernel pointers and the kernel log from unprivileged users
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
# Only root may load eBPF (Tetragon runs as root)
kernel.unprivileged_bpf_disabled = 1
# 1 = blind JIT constants for unprivileged programs. 2 (also root) stops Tetragon loading on 5.15
# (JIT-always-on kernel: a program the hardened JIT cannot compile fails with "operation not supported").
net.core.bpf_jit_harden = 1
# No core dumps from setuid programs
fs.suid_dumpable = 0
fs.protected_fifos = 1
fs.protected_regular = 1
# Network: ignore redirects/source routing, log martians, SYN flood protection
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.secure_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.conf.default.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.tcp_syncookies = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
EOF
run sysctl -q --system

say "sshd hardening (validated with sshd -t before reload)"
{
  echo "# AcademicPlanning baseline - first match wins, so this file sorts before 50-cloud-init.conf"
  echo "MaxAuthTries 4"
  echo "LoginGraceTime 30"
  echo "X11Forwarding no"
  echo "ClientAliveInterval 300"
  echo "ClientAliveCountMax 3"
  [ $KEYS_ONLY = 1 ] && { echo "PasswordAuthentication no"; echo "KbdInteractiveAuthentication no"; }
  true
} | put /etc/ssh/sshd_config.d/05-acp-hardening.conf 0644
if [ $DRY = 0 ]; then
  if sshd -t; then systemctl reload ssh; echo "sshd reloaded (existing sessions are not affected)"
  else echo "sshd -t failed - removing drop-in"; rm -f /etc/ssh/sshd_config.d/05-acp-hardening.conf; fi
fi

say "fail2ban (sshd)"
put /etc/fail2ban/jail.d/acp-sshd.local 0644 <<'EOF'
[sshd]
enabled  = true
backend  = systemd
maxretry = 6
findtime = 10m
bantime  = 30m
ignoreip = 127.0.0.1/8 ::1
EOF
run systemctl enable --now fail2ban
run systemctl restart fail2ban

say "Tetragon $TETRAGON_VERSION (checksum-verified release from github.com/cilium/tetragon)"
if [ $DRY = 1 ]; then echo "+ download, verify sha256 $TETRAGON_SHA256, run bundled install.sh"
elif ! { command -v tetragon >/dev/null && tetragon --version 2>/dev/null | grep -q "${TETRAGON_VERSION#v}"; }; then
  T=$(mktemp -d)
  curl -fsSL -o "$T/t.tgz" "https://github.com/cilium/tetragon/releases/download/$TETRAGON_VERSION/tetragon-$TETRAGON_VERSION-amd64.tar.gz"
  echo "$TETRAGON_SHA256  $T/t.tgz" | sha256sum -c -
  tar -C "$T" -xzf "$T/t.tgz"
  bash "$T/tetragon-$TETRAGON_VERSION-amd64/install.sh" >/dev/null
  rm -rf "$T"
fi
put /etc/tetragon/tetragon.conf.d/export-file-max-size-mb 0644 <<<'50'
put /etc/tetragon/tetragon.conf.d/export-file-max-backups 0644 <<<'5'
# Optional features; an earlier run that found the kernel cannot load them leaves <opt>.disabled behind.
[ -f /etc/tetragon/enable-process-cred.disabled ] || put /etc/tetragon/tetragon.conf.d/enable-process-cred 0644 <<<'true'
[ -f /etc/tetragon/enable-ancestors.disabled ]    || put /etc/tetragon/tetragon.conf.d/enable-ancestors 0644 <<<'base,kprobe'
for p in "$HERE"/tetragon/*.yaml; do put "/etc/tetragon/tetragon.tp.d/$(basename "$p")" 0644 < "$p"; done
# Keep the agent small on a 8 GB host
put /etc/systemd/system/tetragon.service.d/10-acp-limits.conf 0644 <<'EOF'
[Service]
MemoryHigh=350M
MemoryMax=600M
Nice=5
EOF
if [ $DRY = 0 ]; then
  # Loading the BPF programs takes ~30-40 s and systemd reports "active" meanwhile, so "up" means the gRPC
  # API answers. If the agent cannot load, try without the optional features, one at a time.
  tetragon_up() {
    systemctl reset-failed tetragon 2>/dev/null || true; systemctl restart tetragon
    for _ in $(seq 1 90); do tetra status >/dev/null 2>&1 && return 0; sleep 1; done; return 1
  }
  systemctl daemon-reload; systemctl enable -q tetragon
  if ! tetragon_up; then
    for opt in enable-ancestors enable-process-cred; do
      [ -f "/etc/tetragon/tetragon.conf.d/$opt" ] || continue
      echo "tetragon did not start - retrying without $opt"
      mv "/etc/tetragon/tetragon.conf.d/$opt" "/etc/tetragon/$opt.disabled"
      tetragon_up && break
    done
  fi
  if tetra status >/dev/null 2>&1; then tetra tracingpolicy list
  else echo "TETRAGON NOT RUNNING - stopping it so it does not crash-loop"; systemctl stop tetragon
       journalctl -u tetragon -n 20 --no-pager -o cat | grep -E 'level=(error|fatal)' | tail -3; fi
fi

say "PM2-aware alert log: /var/log/tetragon/alerts.log (readable by group adm)"
# Root runs a ROOT-OWNED copy: never execute files the app user can edit.
run install -D -o root -g root -m 0755 "$HERE/tetra_pm2.py" /usr/local/lib/acp-security/tetra_pm2.py
put /etc/systemd/system/tetragon-pm2-alerts.service 0644 <<EOF
[Unit]
Description=Tetragon alerts labelled with PM2 app / container
After=tetragon.service
Requires=tetragon.service
[Service]
Environment=ACP_APP_USER=$APP_USER
ExecStart=/bin/sh -c 'tail -n0 -F /var/log/tetragon/tetragon.log | /usr/bin/python3 /usr/local/lib/acp-security/tetra_pm2.py >> /var/log/tetragon/alerts.log'
Restart=always
RestartSec=10
MemoryMax=100M
Nice=10
[Install]
WantedBy=multi-user.target
EOF
put /etc/logrotate.d/acp-tetragon-alerts 0644 <<'EOF'
/var/log/tetragon/alerts.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
  create 0640 root adm
  copytruncate
}
EOF
if [ $DRY = 0 ]; then
  install -d -m 0750 -g adm /var/log/tetragon; touch /var/log/tetragon/alerts.log
  chown root:adm /var/log/tetragon/alerts.log; chmod 0640 /var/log/tetragon/alerts.log
  systemctl daemon-reload; systemctl enable -q --now tetragon-pm2-alerts; systemctl restart tetragon-pm2-alerts
fi

say "rootless podman for $APP_USER (linger + cgroup controller delegation)"
run loginctl enable-linger "$APP_USER"
put /etc/systemd/system/user@.service.d/delegate.conf 0644 <<'EOF'
[Service]
Delegate=cpu cpuset io memory pids
EOF
run systemctl daemon-reload
grep -q "^$APP_USER:" /etc/subuid || run usermod --add-subuids 100000-165535 --add-subgids 100000-165535 "$APP_USER"
if [ $DRY = 0 ]; then echo "podman $(podman --version | awk '{print $3}') ready; cgroup delegation applies at the next login of $APP_USER"; fi

say "files: .env secrets readable only by their owner"
if [ $DRY = 0 ]; then
  # Found: every .env is root-owned and world-readable (644); rust-comm-service/.env is a symlink to server/.env.
  # The services run as $APP_USER, so owner = $APP_USER, mode 600 (systemd reads EnvironmentFile as root anyway).
  find /opt/View/AcademicPlanning -maxdepth 2 -name .env -print0 | while IFS= read -r -d '' f; do
    t=$(readlink -f "$f"); chown "$APP_USER:$APP_USER" "$t"; chmod 600 "$t"; stat -c '%a %U %n' "$t"
  done
fi

say "baseline audit (lynis, ~1 min) -> /var/log/lynis-acp-baseline.txt"
if [ $DRY = 0 ]; then
  lynis audit system --quick --no-colors > /var/log/lynis-acp-baseline.txt 2>&1 || true
  grep -E "Hardening index" /var/log/lynis-acp-baseline.txt || true
fi

say "left for you to review (not changed)"
ufw status verbose || true
if redis-cli -h 127.0.0.1 ping 2>/dev/null | grep -q PONG; then
  echo "WARNING: Redis on 127.0.0.1 accepts commands without a password (shared by several apps)."
fi
echo; echo "done. alerts: tail -f /var/log/tetragon/alerts.log   per app: sudo bash $HERE/tetra-pm2.sh ACPserver"
