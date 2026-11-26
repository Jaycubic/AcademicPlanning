"""
Locust load model for the Academic Planning API (CLONE stack only).

Auth: a session minted by perf/tools/mint-session.mjs, passed via ACCESS_TOKEN (cookie value),
X_DEVICE_ID and USER_AGENT env vars. With SINGLE_SESSION=off on the perf stack every virtual user
may share that session; otherwise set LOCUST_USER_TOKENS_FILE to a file with one token|device|ua per line.

Traffic mix mirrors how the app is used: mostly dashboard / list reads, planning screens next,
heavier reports rarely. All tasks are READ-ONLY; writes are opt-in (WRITE_TESTS=1) and target the clone.

Run:   locust -f perf/locust/locustfile.py --host http://127.0.0.1:5050
Gate:  node ci/perf-locust.mjs   (headless, fails on the thresholds below)
"""
import os
import random

from locust import HttpUser, between, events, task

TOKEN = os.environ.get("ACCESS_TOKEN", "")
DEVICE = os.environ.get("X_DEVICE_ID", "perf-device-0001")
UA = os.environ.get(
    "USER_AGENT",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
)
CYCLE_ID = os.environ.get("CYCLE_ID", "1")
WRITE_TESTS = os.environ.get("WRITE_TESTS") == "1"

# thresholds enforced when run headless (ci/perf-locust.mjs sets them); override via env
P95_MS = int(os.environ.get("LOCUST_P95_MS", "1500"))
ERROR_RATE = float(os.environ.get("LOCUST_MAX_ERROR_RATE", "0.01"))


class StaffUser(HttpUser):
    wait_time = between(1, 4)

    def on_start(self):
        if not TOKEN:
            raise RuntimeError("ACCESS_TOKEN is not set - run perf/tools/mint-session.mjs first")
        self.client.headers.update({"x-device-id": DEVICE, "user-agent": UA})
        self.client.cookies.set("accessToken", TOKEN)

    # ---- dashboard + lists (hot path) -------------------------------------------------
    @task(10)
    def dashboard_counts(self):
        for path in ("/api/students/total-count", "/api/dashboard/major-count", "/api/dashboard/minor-count"):
            self.client.get(path, name=path)

    @task(8)
    def students_lists(self):
        page = random.randint(1, 20)
        self.client.get(f"/api/students?page={page}&limit=50", name="/api/students?page")
        self.client.get("/api/students/batches", name="/api/students/batches")

    @task(6)
    def major_minor(self):
        self.client.get("/api/students-major-minor?page=1&limit=50", name="/api/students-major-minor")
        self.client.get("/api/students-major-minor/unique", name="/api/students-major-minor/unique")

    @task(6)
    def annexure(self):
        self.client.get("/api/annexure?page=1&limit=100", name="/api/annexure")
        self.client.get("/api/annexure/unique", name="/api/annexure/unique")

    # ---- planning screens ------------------------------------------------------------
    @task(8)
    def planning_cycles(self):
        self.client.get("/api/planning/cycles", name="/api/planning/cycles")
        self.client.get(f"/api/planning/cycles/{CYCLE_ID}", name="/api/planning/cycles/:id")

    @task(5)
    def planning_capacity(self):
        self.client.get(f"/api/planning/cycles/{CYCLE_ID}/capacity/summary", name="/api/planning/cycles/:id/capacity/summary")
        self.client.get(f"/api/planning/cycles/{CYCLE_ID}/capacity/courses", name="/api/planning/cycles/:id/capacity/courses")

    @task(4)
    def planning_allocation(self):
        self.client.get(f"/api/planning/cycles/{CYCLE_ID}/allocation/runs", name="/api/planning/cycles/:id/allocation/runs")
        self.client.get(f"/api/planning/cycles/{CYCLE_ID}/allocation/rows?limit=100", name="/api/planning/cycles/:id/allocation/rows")
        self.client.get(f"/api/planning/cycles/{CYCLE_ID}/allocation/conflicts", name="/api/planning/cycles/:id/allocation/conflicts")

    # ---- heavier reads (rare) --------------------------------------------------------
    @task(2)
    def degree_progress(self):
        self.client.get("/api/degreeprogressaudit?page=1&limit=50", name="/api/degreeprogressaudit")
        self.client.get("/api/degreeprogressaudit/unique", name="/api/degreeprogressaudit/unique")

    @task(1)
    def profile_and_session(self):
        self.client.get("/api/auth/profile", name="/api/auth/profile")
        self.client.get("/api/auth/session", name="/api/auth/session")

    @task(1)
    def maintenance_status_public(self):
        with self.client.get("/api/maintenance/status", name="/api/maintenance/status (public)", catch_response=True) as r:
            r.success() if r.status_code == 200 else r.failure(f"status {r.status_code}")


@events.quitting.add_listener
def enforce_thresholds(environment, **_):
    stats = environment.stats.total
    if stats.num_requests == 0:
        return
    p95 = stats.get_response_time_percentile(0.95)
    fail_ratio = stats.fail_ratio
    problems = []
    if p95 > P95_MS:
        problems.append(f"p95 {p95:.0f} ms > {P95_MS} ms")
    if fail_ratio > ERROR_RATE:
        problems.append(f"error rate {fail_ratio:.2%} > {ERROR_RATE:.2%}")
    if problems:
        print("LOCUST THRESHOLDS FAILED: " + "; ".join(problems))
        environment.process_exit_code = 1
    else:
        print(f"LOCUST THRESHOLDS OK: p95 {p95:.0f} ms, errors {fail_ratio:.2%}")
