"""Tell the Node worker that new biometric punches landed, so it rebuilds attendance now instead of at the next
cron tick. Same Redis channel the API uses for Add/Drop (server/service/attendanceSyncTrigger.js).
Best-effort: a Redis problem must never stall or fail the 10-second punch sync (the Node cron is the safety net)."""
import os

CHANNEL = 'attendance:sync-request'


def redis_kwargs():
    return dict(
        host=os.getenv('REDIS_HOST', '127.0.0.1'),
        port=int(os.getenv('REDIS_PORT', '6379')),
        password=os.getenv('REDIS_PASSWORD') or None,
        socket_timeout=2, socket_connect_timeout=2,
    )


def notify_attendance_sync(client=None):
    try:
        if client is None:
            import redis
            client = redis.Redis(**redis_kwargs())
        client.publish(CHANNEL, 'punches')
        return True
    except Exception as e:  # noqa: BLE001 - best effort by design
        print(f'[attendance_notify] not published: {e}')
        return False
