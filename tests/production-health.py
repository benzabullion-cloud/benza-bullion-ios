from datetime import datetime, timezone
import runpy
import unittest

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


if __name__ == "__main__":
    unittest.main()
