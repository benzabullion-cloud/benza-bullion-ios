import runpy
import tempfile
from pathlib import Path
import unittest

config = runpy.run_path("scripts/configure-app-backend.py")
source = Path("App/public/index.html").read_text(encoding="utf-8")
groups = {"CI_WORKFLOW": "Groups Internal TestFlight", "CI_BRANCH": "feature/community-groups"}


class BackendEnvironmentTests(unittest.TestCase):
    def bundle(self, env):
        with tempfile.TemporaryDirectory() as temp:
            index = Path(temp) / "index.html"
            index.write_text(source, encoding="utf-8")
            mode = config["configure"](index, env)
            self.assertEqual(config["verify"](index, env), mode)
            self.assertEqual((index.parent / "benza-backend-environment.txt").read_text(), mode)
            return mode, index.read_text(encoding="utf-8")

    def test_public_build_preserves_web_client(self):
        self.assertEqual(self.bundle({"CI_WORKFLOW": "App Store", "CI_BRANCH": "main"}), ("production", source))

    def test_internal_build_uses_staging_host_key_and_verifier(self):
        mode, index = self.bundle(groups)
        self.assertEqual(mode, "staging")
        self.assertNotIn(config["PRODUCTION"], index)
        self.assertIn(config["STAGING_KEY"], index)
        self.assertNotIn("benza-storekit-verifier.vercel.app", index)
        self.assertEqual(index.count(f'{config["STAGING"]}/functions/v1/benza-storekit-entitlement'), 2)

    def test_integrated_internal_build_uses_production(self):
        internal_release = {"CI_WORKFLOW": "Groups Internal TestFlight 2", "CI_BRANCH": "release/community-groups-internal"}
        self.assertEqual(self.bundle(internal_release), ("production", source))
        with self.assertRaises(ValueError):
            self.bundle({**internal_release, "CI_WORKFLOW": "App Store"})

    def test_archive_with_production_client_in_groups_fails(self):
        with tempfile.TemporaryDirectory() as temp:
            index = Path(temp) / "index.html"
            index.write_text(source, encoding="utf-8")
            (index.parent / "benza-backend-environment.txt").write_text("staging", encoding="utf-8")
            with self.assertRaises(ValueError):
                config["verify"](index, groups)

    def test_mixed_environment_fails_build(self):
        for env in (
            {**groups, "BENZA_BACKEND_ENVIRONMENT": "production"},
            {**groups, "CI_BRANCH": "main"},
            {**groups, "CI_WORKFLOW": "Groups Internal TestFlight 2"},
            {"CI_WORKFLOW": "Groups Internal TestFlight 2", "CI_BRANCH": "main"},
            {"CI_WORKFLOW": "App Store", "CI_BRANCH": "feature/community-groups"},
            {"CI_WORKFLOW": "App Store", "BENZA_BACKEND_ENVIRONMENT": "staging"},
        ):
            with self.subTest(env=env), self.assertRaises(ValueError):
                self.bundle(env)


if __name__ == "__main__":
    unittest.main()
