#!/usr/bin/env python3
"""Tetragon events, labelled with the PM2 app (or acp-* container) they belong to.

  sudo tail -F /var/log/tetragon/tetragon.log | python3 ops/security/tetra_pm2.py              # alerts only
  sudo tail -F /var/log/tetragon/tetragon.log | python3 ops/security/tetra_pm2.py --app ACPserver  # one app, all events
  sudo tail -F /var/log/tetragon/tetragon.log | python3 ops/security/tetra_pm2.py --all         # every PM2 app

PM2 apps are found by pid (`pm2 jlist` of the app user) and podman containers by id (`podman ps`),
refreshed every 30 s. A process belongs to an app when it, its parent or any ancestor is that app.
"""
import ipaddress, json, os, subprocess, sys, time

APP_USER = os.environ.get('ACP_APP_USER', 'jofrey')
SHELLS = {'sh', 'bash', 'dash', 'zsh', 'ksh', 'curl', 'wget', 'nc', 'ncat', 'netcat', 'socat', 'telnet',
          'perl', 'ruby', 'php', 'ssh', 'scp', 'base64', 'chmod', 'crontab'}
SENSITIVE = ('/etc/shadow', '/etc/gshadow', '/etc/sudoers', '/etc/ssh/', '/root/', f'/home/{APP_USER}/.ssh/')
APP_TREE = '/opt/View/AcademicPlanning/'
SYSTEM_READERS = {'/usr/sbin/sshd', '/usr/bin/sudo', '/usr/bin/su', '/usr/bin/passwd', '/usr/bin/login',
                  '/usr/sbin/cron', '/usr/lib/systemd/systemd', '/usr/sbin/unix_chkpwd', '/sbin/unix_chkpwd',
                  '/usr/lib/systemd/systemd-logind', '/usr/sbin/sshd-session', '/usr/sbin/useradd',
                  '/usr/sbin/usermod', '/usr/bin/chage', '/usr/sbin/fail2ban-server'}


def _body(ev):
    for k in ('process_exec', 'process_kprobe', 'process_exit', 'process_tracepoint'):
        if k in ev:
            return k, ev[k]
    return None, {}


def app_for(ev, pids, containers=None):
    _, b = _body(ev)
    chain = [b.get('process') or {}, b.get('parent') or {}] + list(b.get('ancestors') or [])
    for p in chain:
        if p.get('pid') in pids:
            return pids[p['pid']]
    cid = (b.get('process') or {}).get('docker')
    if cid and containers:
        for full, name in containers.items():
            if full.startswith(cid) or cid.startswith(full):
                return name
    return None


def _public(addr):
    try:
        ip = ipaddress.ip_address(addr)
        return not (ip.is_private or ip.is_loopback or ip.is_link_local)
    except ValueError:
        return False


def classify(ev, app):
    kind, b = _body(ev)
    p = b.get('process') or {}
    binary = p.get('binary') or ''
    if kind == 'process_exec' and app:
        name = os.path.basename(binary)
        args = p.get('arguments') or ''
        if name in SHELLS or (name.startswith('python') and args.startswith('-c')):
            return 'ALERT shell/network tool spawned by app'
        return None
    if kind == 'process_kprobe':
        fn = b.get('function_name')
        args = b.get('args') or []
        if fn in ('security_file_permission', 'security_path_truncate', 'security_mmap_file'):
            path = ((args[0] if args else {}).get('file_arg') or (args[0] if args else {}).get('path_arg') or {}).get('path', '')
            if path.startswith(APP_TREE) and path.endswith('.env'):
                return None if app else 'ALERT sensitive file access'
            if path.startswith(SENSITIVE) and binary not in SYSTEM_READERS:
                return 'ALERT sensitive file access'
            return None
        if fn == 'tcp_connect' and app:
            sock = (args[0] if args else {}).get('sock_arg') or {}
            return 'NOTICE outbound connection' if _public(sock.get('daddr', '')) else None
    return None


def describe(ev, app):
    kind, b = _body(ev)
    p = b.get('process') or {}
    head = f"{ev.get('time', '')} [{app or '-'}]"
    if kind == 'process_kprobe':
        fn = b.get('function_name')
        a0 = (b.get('args') or [{}])[0]
        if 'sock_arg' in a0:
            s = a0['sock_arg']
            return f"{head} {fn} {p.get('binary')} -> {s.get('daddr')}:{s.get('dport')}"
        path = (a0.get('file_arg') or a0.get('path_arg') or {}).get('path', '')
        return f"{head} {fn} {p.get('binary')} {path}"
    return f"{head} {kind} {p.get('binary')} {p.get('arguments', '')}".rstrip()


def _pm2_pids():
    try:
        cmd = ['pm2', 'jlist'] if os.geteuid() != 0 else ['runuser', '-u', APP_USER, '--', 'pm2', 'jlist']
        apps = json.loads(subprocess.run(cmd, capture_output=True, text=True, timeout=20).stdout or '[]')
        return {a['pid']: a['name'] for a in apps if a.get('pid')}
    except Exception:
        return {}


def _containers():
    try:
        cmd = ['podman', 'ps', '--no-trunc', '--format', '{{.ID}} {{.Names}}']
        if os.geteuid() == 0:
            cmd = ['runuser', '-u', APP_USER, '--', 'env', f'XDG_RUNTIME_DIR=/run/user/{_uid()}'] + cmd
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=20).stdout
        return {cid: name[4:] if name.startswith('acp-') else name for cid, name in (l.split(' ', 1) for l in out.split('\n') if ' ' in l)}
    except Exception:
        return {}


def _uid():
    import pwd
    return pwd.getpwnam(APP_USER).pw_uid


def main(argv):
    only = argv[argv.index('--app') + 1] if '--app' in argv else None
    show_all = '--all' in argv
    pids, containers, stamp = {}, {}, 0
    for line in sys.stdin:
        if time.time() - stamp > 30:
            pids, containers, stamp = _pm2_pids(), _containers(), time.time()
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        app = app_for(ev, pids, containers)
        if only:
            if app == only:
                print(describe(ev, app), flush=True)
            continue
        if show_all and app:
            print(describe(ev, app), flush=True)
            continue
        verdict = classify(ev, app)
        if verdict:
            print(f"{verdict}: {describe(ev, app)}", flush=True)


if __name__ == '__main__':
    main(sys.argv[1:])
