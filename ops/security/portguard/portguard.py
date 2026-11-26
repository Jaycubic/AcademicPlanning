#!/usr/bin/env python3
"""Port Guard - closes firewall (ufw) openings that nothing uses any more.

A ufw ALLOW rule is "used" while some process listens on one of its ports on a non-loopback address.
A rule that stays unused for GRACE_HOURS in a row (default and maximum 24, checked every 15 min) is deleted and logged. Never touched:
port 22, ufw app profiles (OpenSSH, ...), ports in /etc/portguard/keep, rules commented "portguard:keep".

  sudo portguard status                    what is open, what is unused since when, when it will close
  sudo portguard run [--apply]             one evaluation (the hourly timer runs it with --apply)
  sudo portguard open 8080[/tcp] --for 2h [--from 172.16.0.0/16]
                                           temporary opening, closed automatically when it expires
  sudo portguard keep 8443                 never close this port
  sudo portguard close 8080                close now (all ALLOW rules for that port)
"""
import json, os, re, subprocess, sys, time
from dataclasses import dataclass, field

CONF_DIR = '/etc/portguard'
STATE_DIR = '/var/lib/portguard'
STATE = f'{STATE_DIR}/state.json'
SUMMARY = f'{STATE_DIR}/summary.txt'
LOG = '/var/log/portguard.log'
DB_PORTS = {3306, 5432, 6379, 27017, 9200, 11211, 1433}
EXPIRES = re.compile(r'portguard-expires=(\d+)')
MAX_GRACE_HOURS = 24   # an opening nobody uses is closed within a day, whatever the config says

RULE = re.compile(
    r'^\[\s*(?P<num>\d+)\]\s+(?P<to>.+?)\s{2,}(?P<action>ALLOW|DENY|REJECT|LIMIT)(?:\s+(?P<dir>IN|OUT|FWD))?'
    r'\s+(?P<src>.+?)(?:\s+#\s*(?P<comment>.*))?\s*$')


@dataclass
class Rule:
    num: int
    raw_to: str
    action: str
    src: str
    v6: bool
    comment: str = ''
    direction: str = 'IN'
    dst: str = ''
    ports: set = None
    proto: str = 'any'
    app: str = ''
    key: str = field(default='')


def _ports(spec):
    out = set()
    for part in spec.split(','):
        if ':' in part:
            a, b = part.split(':', 1)
            out.update(range(int(a), int(b) + 1))
        else:
            out.add(int(part))
    return out


def parse_ufw_numbered(text):
    rules = []
    for line in text.splitlines():
        m = RULE.match(line.strip())
        if not m:
            continue
        to, src = m['to'].strip(), m['src'].strip()
        v6 = '(v6)' in to or '(v6)' in src
        to = to.replace('(v6)', '').strip()
        src = src.replace('(v6)', '').strip()
        r = Rule(num=int(m['num']), raw_to=to, action=m['action'], src=src.replace('(out)', '').strip(), v6=v6,
                 comment=(m['comment'] or '').strip(), direction=m['dir'] or 'IN')
        app = re.search(r'\(([^)]+)\)\s*$', to)
        if app:
            r.app, to = app.group(1), to[:app.start()].strip()
        toks = to.split()
        if len(toks) == 2:
            r.dst, to = toks[0], toks[1]
        pm = re.fullmatch(r'([\d,:]+)(?:/(tcp|udp))?', to)
        if pm:
            r.ports, r.proto = _ports(pm.group(1)), pm.group(2) or 'any'
        else:
            r.app = r.app or to
        r.key = f"{r.dst or '*'}|{to}|{r.src}|{'v6' if v6 else 'v4'}"
        rules.append(r)
    return rules


def parse_listeners(ss_text):
    """`ss -H -lntu` -> {(proto, port)} reachable from outside (not bound to loopback only)."""
    out = set()
    for line in ss_text.splitlines():
        f = line.split()
        if len(f) < 5:
            continue
        proto = 'tcp' if f[0].startswith('tcp') else 'udp' if f[0].startswith('udp') else None
        if not proto:
            continue
        local = f[4]
        addr, _, port = local.rpartition(':')
        if not port.isdigit():
            continue
        addr = addr.strip('[]').split('%')[0]
        if addr.startswith('127.') or addr == '::1':
            continue
        out.add((proto, int(port)))
    return out


def _used(rule, listen):
    protos = ('tcp', 'udp') if rule.proto == 'any' else (rule.proto,)
    return any((p, port) in listen for p in protos for port in rule.ports)


def evaluate(rules, listen, state, now, keep, grace_hours):
    """-> (actions, new_state). actions: dicts {action: close|warn|pending, rule, reason}."""
    grace_hours = max(1, min(int(grace_hours), MAX_GRACE_HOURS))
    grace = grace_hours * 3600
    new_state, actions = {}, []
    for r in rules:
        if r.action not in ('ALLOW', 'LIMIT') or r.direction != 'IN':
            continue
        exp = EXPIRES.search(r.comment)
        if exp:
            if now >= int(exp.group(1)):
                actions.append({'action': 'close', 'rule': r, 'reason': 'temporary opening expired'})
            continue
        if r.ports is None or 'portguard:keep' in r.comment or r.ports & set(keep):
            continue
        if r.src == 'Anywhere' and r.ports & DB_PORTS:
            actions.append({'action': 'warn', 'rule': r, 'reason': 'database port open to Anywhere'})
        if _used(r, listen):
            continue
        since = state.get(r.key, now)
        new_state[r.key] = since
        if now - since >= grace:
            actions.append({'action': 'close', 'rule': r, 'reason': f'nothing listening for {grace_hours} h'})
        else:
            actions.append({'action': 'pending', 'rule': r, 'since': since, 'closes_at': since + grace,
                            'reason': 'nothing listening'})
    return actions, new_state


# ---------------------------------------------------------------- side effects (root only)

def _sh(*cmd):
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout


def _conf():
    c = {'GRACE_HOURS': '24', 'MODE': 'enforce'}
    try:
        for line in open(f'{CONF_DIR}/config'):
            if '=' in line and not line.lstrip().startswith('#'):
                k, v = line.split('=', 1)
                c[k.strip()] = v.strip()
    except FileNotFoundError:
        pass
    return c


def _keep():
    keep = {22}
    try:
        for line in open(f'{CONF_DIR}/keep'):
            line = line.split('#')[0].strip()
            if line.isdigit():
                keep.add(int(line))
    except FileNotFoundError:
        pass
    return frozenset(keep)


def _log(msg):
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line)
    with open(LOG, 'a') as f:
        f.write(line + '\n')


def _load_state():
    try:
        return json.load(open(STATE))
    except (FileNotFoundError, ValueError):
        return {}


def _save_state(state):
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = STATE + '.tmp'
    json.dump(state, open(tmp, 'w'), indent=1)
    os.replace(tmp, STATE)


def _delete(key):
    """Delete the rule with this identity; numbers shift after each delete, so re-read every time."""
    for r in parse_ufw_numbered(_sh('ufw', 'status', 'numbered')):
        if r.key == key:
            _sh('ufw', '--force', 'delete', str(r.num))
            return True
    return False


def _describe(r):
    return f"{(r.dst + ' ') if r.dst else ''}{r.raw_to}{' (v6)' if r.v6 else ''} from {r.src}" + (f"  # {r.comment}" if r.comment else '')


def _fmt_time(t):
    return time.strftime('%Y-%m-%d %H:%M', time.localtime(t))


def cmd_run(apply):
    conf = _conf()
    apply = apply and conf.get('MODE', 'enforce') == 'enforce'
    rules = parse_ufw_numbered(_sh('ufw', 'status', 'numbered'))
    listen = parse_listeners(_sh('ss', '-H', '-lntu'))
    actions, state = evaluate(rules, listen, _load_state(), int(time.time()), _keep(), int(conf['GRACE_HOURS']))
    summary = []
    for a in actions:
        r = a['rule']
        if a['action'] == 'close':
            if apply and _delete(r.key):
                _log(f"CLOSED {_describe(r)} - {a['reason']}")
                state.pop(r.key, None)
            else:
                summary.append(f"would close: {_describe(r)} - {a['reason']}")
        elif a['action'] == 'pending':
            summary.append(f"unused since {_fmt_time(a['since'])}, closes {_fmt_time(a['closes_at'])}: {_describe(r)}")
        elif a['action'] == 'warn':
            summary.append(f"WARNING {a['reason']}: {_describe(r)}")
    _save_state(state)
    with open(SUMMARY, 'w') as f:
        f.write(f"Port Guard ({_fmt_time(time.time())}): {len(summary)} item(s). Details: sudo portguard status\n")
        f.writelines(f"  {s}\n" for s in summary[:15])
    return summary


def cmd_status():
    for s in cmd_run(apply=False) or ['every open port has a listener - nothing to clean']:
        print(s)


def _duration(s):
    m = re.fullmatch(r'(\d+)([mhd])', s)
    if not m:
        raise SystemExit('duration like 30m, 2h or 3d')
    return int(m.group(1)) * {'m': 60, 'h': 3600, 'd': 86400}[m.group(2)]


def cmd_open(args):
    spec = args[0]
    until = int(time.time()) + _duration(args[args.index('--for') + 1]) if '--for' in args else None
    if until is None:
        raise SystemExit('use --for <duration>; for a permanent opening use ufw allow + portguard keep')
    src = args[args.index('--from') + 1] if '--from' in args else 'any'
    port, _, proto = spec.partition('/')
    cmd = ['ufw', 'allow', 'from', src, 'to', 'any', 'port', port]
    if proto:
        cmd += ['proto', proto]
    cmd += ['comment', f'portguard-expires={until}']
    _sh(*cmd)
    _log(f"OPENED {spec} from {src} until {_fmt_time(until)}")


def cmd_keep(port):
    os.makedirs(CONF_DIR, exist_ok=True)
    with open(f'{CONF_DIR}/keep', 'a') as f:
        f.write(f'{int(port)}\n')
    print(f'port {port} will never be closed by Port Guard')


def cmd_close(port):
    port = int(port)
    while True:
        hit = [r for r in parse_ufw_numbered(_sh('ufw', 'status', 'numbered'))
               if r.action == 'ALLOW' and r.ports and port in r.ports and len(r.ports) == 1]
        if not hit:
            break
        _sh('ufw', '--force', 'delete', str(hit[0].num))
        _log(f"CLOSED {_describe(hit[0])} - closed by hand")


def main(argv):
    if os.geteuid() != 0:
        raise SystemExit('run with sudo')
    if not argv or argv[0] in ('-h', '--help'):
        print(__doc__); return
    c, rest = argv[0], argv[1:]
    if c == 'status': cmd_status()
    elif c == 'run': [print(s) for s in cmd_run(apply='--apply' in rest)]
    elif c == 'open': cmd_open(rest)
    elif c == 'keep': cmd_keep(rest[0])
    elif c == 'close': cmd_close(rest[0])
    else: raise SystemExit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
