#!/usr/bin/env bash
# Sample host + process health every 5 s while a load test runs:  sampler.sh <out.csv> <seconds>
# Columns: epoch, load1, mem_avail_mb, swap_used_mb, stress_cpu%, stress_rss_mb, live_probe_ms (ACPserver :5050)
out="$1"; dur="${2:-900}"; end=$(( $(date +%s) + dur ))
echo "t,load1,avail_mb,swap_mb,stress_cpu,stress_rss_mb,live_probe_ms,stress_probe_ms" > "$out"
pid() { pm2 pid "$1" 2>/dev/null | tail -1; }
while [ "$(date +%s)" -lt "$end" ]; do
  sp=$(pid ACPstress)
  read -r cpu rss < <(ps -o %cpu=,rss= -p "$sp" 2>/dev/null || echo "0 0")
  live=$(curl -s -o /dev/null -m 10 -w '%{time_total}' localhost:5050/api/roles)
  strs=$(curl -s -o /dev/null -m 10 -w '%{time_total}' localhost:5070/api/roles)
  avail=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
  swap=$(free -m | awk '/Swap/{print $3}')
  echo "$(date +%s),$(cut -d' ' -f1 /proc/loadavg),$avail,$swap,$cpu,$((rss/1024)),$(awk "BEGIN{print $live*1000}"),$(awk "BEGIN{print $strs*1000}")" >> "$out"
  sleep 5
done
