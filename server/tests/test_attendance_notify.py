# python -m unittest tests/test_attendance_notify.py  (from server/)
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import attendance_notify as n


class FakeRedis:
    def __init__(self, fail=False): self.sent, self.fail = [], fail
    def publish(self, ch, msg):
        if self.fail: raise ConnectionError('redis down')
        self.sent.append((ch, msg)); return 1


class NotifyTests(unittest.TestCase):
    def test_publishes_on_the_channel_node_listens_to(self):
        r = FakeRedis()
        self.assertTrue(n.notify_attendance_sync(client=r))
        self.assertEqual(r.sent[0][0], 'attendance:sync-request')

    def test_never_raises_when_redis_is_down(self):
        self.assertFalse(n.notify_attendance_sync(client=FakeRedis(fail=True)))

    def test_builds_client_from_env_when_none_given(self):
        os.environ['REDIS_PASSWORD'] = 'pw'; os.environ['REDIS_HOST'] = 'h'; os.environ['REDIS_PORT'] = '6'
        kw = n.redis_kwargs()
        self.assertEqual((kw['host'], kw['port'], kw['password']), ('h', 6, 'pw'))
        self.assertLessEqual(kw['socket_timeout'], 3)   # a stuck Redis must not stall the 10-second sync loop


if __name__ == '__main__':
    unittest.main()
