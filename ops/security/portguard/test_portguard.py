# python3 -m unittest discover -s ops/security/portguard
import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
from portguard import parse_ufw_numbered, parse_listeners, evaluate, Rule

UFW = """Status: active

     To                         Action      From
     --                         ------      ----
[ 1] 2000/tcp                   ALLOW IN    Anywhere
[ 2] 5000/tcp                   ALLOW IN    Anywhere
[ 3] 22/tcp                     ALLOW IN    Anywhere
[ 4] 3030                       ALLOW IN    Anywhere
[ 5] 8000/tcp                   ALLOW IN    172.16.133.229
[ 6] 192.168.8.10 53/tcp        ALLOW IN    172.16.128.0/18
[ 7] OpenSSH                    ALLOW IN    Anywhere
[ 8] 5432/tcp                   ALLOW IN    172.16.182.155             # Postgres from dev PC
[ 9] 8081/udp                   ALLOW IN    Anywhere
[10] 6000:6010/tcp              ALLOW IN    Anywhere
[11] 9999/tcp                   ALLOW IN    Anywhere                   # portguard-expires=1000
[12] 5000/tcp (v6)              ALLOW IN    Anywhere (v6)
[13] 22/tcp (OpenSSH)           ALLOW IN    Anywhere
"""

SS = """tcp   LISTEN 0      511          0.0.0.0:5000       0.0.0.0:*
tcp   LISTEN 0      511        127.0.0.1:2000       0.0.0.0:*
tcp   LISTEN 0      128          0.0.0.0:22         0.0.0.0:*
tcp   LISTEN 0      511             [::]:3030          [::]:*
tcp   LISTEN 0      244        127.0.0.1:5432       0.0.0.0:*
tcp   LISTEN 0      244     192.168.8.10:5432       0.0.0.0:*
udp   UNCONN 0      0            0.0.0.0:8081       0.0.0.0:*
tcp   LISTEN 0      511                *:6005             *:*
"""

def by_num(rules):
    return {r.num: r for r in rules}

class ParseUfw(unittest.TestCase):
    def setUp(self):
        self.r = by_num(parse_ufw_numbered(UFW))

    def test_port_proto_and_source(self):
        r = self.r[5]
        self.assertEqual((r.ports, r.proto, r.src, r.v6), ({8000}, 'tcp', '172.16.133.229', False))

    def test_port_without_proto_means_both(self):
        self.assertEqual((self.r[4].ports, self.r[4].proto), ({3030}, 'any'))

    def test_destination_address_and_comment(self):
        self.assertEqual((self.r[6].dst, self.r[6].ports), ('192.168.8.10', {53}))
        self.assertEqual(self.r[8].comment, 'Postgres from dev PC')

    def test_app_profile_is_not_a_port_rule(self):
        self.assertIsNone(self.r[7].ports)
        self.assertEqual(self.r[7].app, 'OpenSSH')

    def test_range_and_v6(self):
        self.assertEqual(self.r[10].ports, set(range(6000, 6011)))
        self.assertTrue(self.r[12].v6)
        self.assertEqual(self.r[12].src, 'Anywhere')

    def test_app_name_suffix_on_port_rule(self):
        self.assertEqual((self.r[13].ports, self.r[13].app), ({22}, 'OpenSSH'))

class ParseListeners(unittest.TestCase):
    def test_only_non_loopback_listeners_count(self):
        l = parse_listeners(SS)
        self.assertIn(('tcp', 5000), l)
        self.assertNotIn(('tcp', 2000), l)          # bound to 127.0.0.1 only
        self.assertIn(('tcp', 3030), l)
        self.assertIn(('tcp', 5432), l)             # 192.168.8.10 counts
        self.assertIn(('udp', 8081), l)
        self.assertIn(('tcp', 6005), l)

class Evaluate(unittest.TestCase):
    def setUp(self):
        self.rules = parse_ufw_numbered(UFW)
        self.listen = parse_listeners(SS)
        self.DAY = 86400

    def act(self, state, now, keep=frozenset({22}), grace_hours=24):
        return evaluate(self.rules, self.listen, state, now, keep, grace_hours)

    def test_first_sight_of_unused_rule_starts_the_clock_and_closes_nothing(self):
        actions, state = self.act({}, now=10_000)
        closing = [a for a in actions if a['action'] == 'close']
        self.assertEqual([a['rule'].num for a in closing], [11])   # only the expired temporary rule
        self.assertIn(by_num(self.rules)[1].key, state)            # 2000 is loopback-only -> unused
        self.assertEqual(state[by_num(self.rules)[1].key], 10_000)

    def test_unused_for_24_hours_is_closed(self):
        k = by_num(self.rules)[1].key
        actions, _ = self.act({k: 10_000}, now=10_000 + self.DAY)
        self.assertIn(1, [a['rule'].num for a in actions if a['action'] == 'close'])

    def test_not_closed_before_the_grace_period_ends(self):
        k = by_num(self.rules)[1].key
        actions, _ = self.act({k: 10_000}, now=10_000 + self.DAY - 60)
        self.assertNotIn(1, [a['rule'].num for a in actions if a['action'] == 'close'])

    def test_grace_can_never_exceed_24_hours(self):
        k = by_num(self.rules)[1].key
        actions, _ = self.act({k: 10_000}, now=10_000 + self.DAY, grace_hours=24 * 7)
        self.assertIn(1, [a['rule'].num for a in actions if a['action'] == 'close'])

    def test_used_again_resets_the_clock(self):
        k = by_num(self.rules)[2].key   # 5000 is listening
        _, state = self.act({k: 1}, now=10 * self.DAY)
        self.assertNotIn(k, state)

    def test_ssh_and_app_profiles_are_never_touched(self):
        far = 10_000 + 365 * self.DAY
        old = {r.key: 0 for r in self.rules}
        actions, _ = self.act(old, now=far)
        closed = {a['rule'].num for a in actions if a['action'] == 'close'}
        self.assertTrue({3, 7, 13}.isdisjoint(closed))

    def test_rule_is_used_when_any_port_of_its_range_listens(self):
        k = by_num(self.rules)[10].key
        _, state = self.act({k: 0}, now=30 * self.DAY)
        self.assertNotIn(k, state)

    def test_database_port_open_to_anywhere_is_flagged(self):
        rules = parse_ufw_numbered("[ 1] 5432/tcp                   ALLOW IN    Anywhere\n")
        actions, _ = evaluate(rules, parse_listeners(SS), {}, 0, frozenset({22}), 24)
        self.assertEqual(actions[0]['action'], 'warn')

    def test_outbound_rules_are_ignored(self):
        rules = parse_ufw_numbered("[ 1] 7777/tcp                   ALLOW OUT   Anywhere                   (out)\n")
        actions, state = evaluate(rules, parse_listeners(SS), {}, 0, frozenset({22}), 24)
        self.assertEqual((actions, state), ([], {}))

    def test_deny_rules_are_ignored(self):
        rules = parse_ufw_numbered("[ 1] 7777/tcp                   DENY IN     Anywhere\n")
        actions, state = evaluate(rules, parse_listeners(SS), {}, 0, frozenset({22}), 24)
        self.assertEqual((actions, state), ([], {}))

if __name__ == '__main__':
    unittest.main()
