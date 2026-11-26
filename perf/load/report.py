#!/usr/bin/env python3
"""Summarise a ramp report (+ optional host CSV from sampler.sh).
   python3 report.py ramp.json [host.csv] [--step 0]"""
import csv, json, sys

argv = sys.argv[1:]
step = 0
if '--step' in argv:
    i = argv.index('--step')
    step = int(argv[i + 1])
    del argv[i:i + 2]
args = [a for a in argv if not a.startswith('--')]
r = json.load(open(args[0]))
print('vus    rps    p50    p95    p99   err%')
for s in r['steps']:
    t = s['total']
    print(f"{s['vus']:4d} {t['rps']:6.1f} {t['p50'] or 0:6.0f} {t['p95'] or 0:6.0f} {t['p99'] or 0:6.0f} {t['errorRate']*100:5.1f}  {s.get('verdict','')}")
print(r.get('stoppedBecause') or 'completed')

s = r['steps'][step]
tot = sum(v['n'] for v in s['perEndpoint'].values()) or 1
print(f"\nper endpoint at vus={s['vus']}: share  p50  p95  avgKB  statuses")
for k, v in sorted(s['perEndpoint'].items(), key=lambda x: -(x[1]['p50'] or 0)):
    print(f"{k:26s} {v['n']*100/tot:5.1f}% {v['p50'] or 0:6.0f} {v['p95'] or 0:6.0f} {v.get('avgKb',0):5d}  {v.get('statuses')}")

if len(args) > 1:
    rows = list(csv.DictReader(open(args[1])))
    print('\nhost samples:', len(rows))
    for c in ['load1', 'avail_mb', 'swap_mb', 'stress_cpu', 'stress_rss_mb', 'live_probe_ms', 'stress_probe_ms']:
        v = [float(x[c]) for x in rows if x.get(c) not in (None, '')]
        if v:
            v.sort()
            print(f"{c:16s} min {v[0]:8.1f}  median {v[len(v)//2]:8.1f}  max {v[-1]:8.1f}")
