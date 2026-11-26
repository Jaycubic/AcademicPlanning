# python3 -m unittest ops/security/test_tetra_pm2.py   (run from repo root)
import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
from tetra_pm2 import app_for, classify, describe

PIDS = {100: 'ACPserver', 200: 'rust-planning-service'}

def proc(pid, binary, args=''):
    return {'pid': pid, 'binary': binary, 'arguments': args}

def exec_event(p, parent, ancestors=()):
    return {'process_exec': {'process': p, 'parent': parent, 'ancestors': list(ancestors)}, 'time': 't'}

def kprobe(p, parent, fn, args, ancestors=()):
    return {'process_kprobe': {'process': p, 'parent': parent, 'ancestors': list(ancestors),
                               'function_name': fn, 'args': args}, 'time': 't'}

class AppFor(unittest.TestCase):
    def test_process_itself_is_a_pm2_app(self):
        self.assertEqual(app_for(exec_event(proc(100, '/usr/bin/node'), proc(1, '/sbin/init')), PIDS), 'ACPserver')

    def test_child_of_a_pm2_app_is_attributed_to_it(self):
        ev = exec_event(proc(555, '/usr/bin/python3'), proc(100, '/usr/bin/node'))
        self.assertEqual(app_for(ev, PIDS), 'ACPserver')

    def test_grandchild_is_attributed_through_ancestors(self):
        ev = exec_event(proc(777, '/bin/sh'), proc(555, '/usr/bin/python3'), [proc(100, '/usr/bin/node'), proc(1, '/sbin/init')])
        self.assertEqual(app_for(ev, PIDS), 'ACPserver')

    def test_container_process_is_attributed_by_container_id(self):
        p = dict(proc(4242, '/usr/local/bin/node'), docker='3f9a1c0d2b7e')   # Tetragon truncates the id
        ev = exec_event(p, proc(4200, '/usr/bin/conmon'))
        self.assertEqual(app_for(ev, PIDS, {'3f9a1c0d2b7e5aa1ff00': 'ACPserver'}), 'ACPserver')

    def test_unrelated_process_has_no_app(self):
        self.assertIsNone(app_for(exec_event(proc(9, '/usr/bin/apt'), proc(1, '/sbin/init')), PIDS))

class Classify(unittest.TestCase):
    def test_shell_spawned_by_an_app_is_an_alert(self):
        ev = exec_event(proc(777, '/usr/bin/bash', '-c id'), proc(100, '/usr/bin/node'))
        self.assertEqual(classify(ev, 'ACPserver'), 'ALERT shell/network tool spawned by app')

    def test_expected_python_import_is_not_an_alert(self):
        ev = exec_event(proc(555, '/usr/bin/python3', '/opt/x/scripts/excel_bulk_import.py f.xlsx'), proc(100, '/usr/bin/node'))
        self.assertIsNone(classify(ev, 'ACPserver'))

    def test_sensitive_file_access_is_an_alert_for_anyone(self):
        ev = kprobe(proc(5, '/usr/bin/cat'), proc(1, '/sbin/init'), 'security_file_permission',
                    [{'file_arg': {'path': '/etc/shadow'}}, {'int_arg': 4}])
        self.assertEqual(classify(ev, None), 'ALERT sensitive file access')

    def test_app_reading_its_own_env_is_not_an_alert(self):
        ev = kprobe(proc(100, '/usr/bin/node'), proc(1, '/sbin/init'), 'security_file_permission',
                    [{'file_arg': {'path': '/opt/View/AcademicPlanning/server/.env'}}, {'int_arg': 4}])
        self.assertIsNone(classify(ev, 'ACPserver'))

    def test_other_process_reading_app_env_is_an_alert(self):
        ev = kprobe(proc(5, '/usr/bin/cat'), proc(1, '/sbin/init'), 'security_file_permission',
                    [{'file_arg': {'path': '/opt/View/AcademicPlanning/server/.env'}}, {'int_arg': 4}])
        self.assertEqual(classify(ev, None), 'ALERT sensitive file access')

    def test_outbound_public_connection_from_app_is_notice(self):
        ev = kprobe(proc(100, '/usr/bin/node'), proc(1, '/sbin/init'), 'tcp_connect',
                    [{'sock_arg': {'daddr': '142.250.1.1', 'dport': 443}}])
        self.assertEqual(classify(ev, 'ACPserver'), 'NOTICE outbound connection')

class Describe(unittest.TestCase):
    def test_one_line_summary(self):
        ev = kprobe(proc(100, '/usr/bin/node'), proc(1, '/sbin/init'), 'tcp_connect',
                    [{'sock_arg': {'daddr': '142.250.1.1', 'dport': 443}}])
        self.assertEqual(describe(ev, 'ACPserver'), 't [ACPserver] tcp_connect /usr/bin/node -> 142.250.1.1:443')

if __name__ == '__main__':
    unittest.main()
