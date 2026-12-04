from datetime import datetime, timezone
import runpy
import unittest
from unittest.mock import MagicMock, patch

probe = runpy.run_path("scripts/check-production-health.py")


class HealthProbeTests(unittest.TestCase):
    def test_open_and_closed_market(self):
        for timestamp, expected in (
            ("2026-12-04T21:59:00Z", True),
            ("2026-12-04T22:00:00Z", False),
            ("2026-12-06T23:10:00Z", False),
            ("2026-12-06T23:16:00Z", True),
            ("2026-07-06T21:30:00Z", False),
        ):
            with self.subTest(timestamp=timestamp):
                self.assertEqual(probe["freshness_required"](datetime.fromisoformat(timestamp)), expected)

    def test_provider_time_and_price_validation(self):
        now = datetime(2026, 12, 2, 12, tzinfo=timezone.utc)
        errors = probe["quote_errors"]
        fresh = "2026-12-02T11:59:00Z"
        stale = "2026-12-01T00:00:00Z"
        self.assertEqual(errors(12, fresh, now, True), [])
        self.assertTrue(errors(12, stale, now, True))
        self.assertEqual(errors(12, stale, now, False), [])
        self.assertTrue(errors(None, fresh, now, False))
        self.assertTrue(errors(0, fresh, now, False))
        self.assertTrue(errors(12, "2026-12-02T12:02:00Z", now, False))
        self.assertTrue(errors(12, None, now, False))


class WorkerHealthTests(unittest.TestCase):
    def test_http_health_flags_are_required(self):
        env = {"BENZA_MONITOR_HTTP_TOKEN": "fictional"}
        probe_worker_health = probe["probe_worker_health"]
        with patch.dict("os.environ", {}, clear=True):
            self.assertTrue(probe_worker_health())
        opener = MagicMock()
        response = opener.open.return_value.__enter__.return_value
        with patch.dict("os.environ", env), patch.dict(
            probe_worker_health.__globals__, {"build_opener": lambda *_: opener}
        ):
            response.read.return_value = b'{"notification_worker_healthy": true, "portfolio_snapshots_recent": true}'
            self.assertEqual(probe_worker_health(), [])
            response.read.return_value = b'{"notification_worker_healthy": false, "portfolio_snapshots_recent": true}'
            self.assertIn("price-alert worker unhealthy", probe_worker_health()[0])
            response.read.return_value = b'{"notification_worker_healthy": "true", "portfolio_snapshots_recent": true}'
            self.assertEqual(probe_worker_health(), ["worker health endpoint returned invalid signals"])
            opener.open.side_effect = OSError("fictional network error")
            self.assertEqual(probe_worker_health(), ["worker health endpoint could not be verified"])

    def test_health_credential_is_not_forwarded_on_redirect(self):
        with self.assertRaises(ValueError):
            probe["NoHealthRedirect"]().redirect_request()


if __name__ == "__main__":
    unittest.main()
