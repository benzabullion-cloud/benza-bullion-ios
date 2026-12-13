import runpy
import tempfile
from pathlib import Path
import unittest

config = runpy.run_path("scripts/configure-app-backend.py")
source = Path("App/public/index.html").read_text(encoding="utf-8")
confirmation = Path("App/public/verify-email.html").read_text(encoding="utf-8")
groups = {"CI_WORKFLOW": "Groups Internal TestFlight", "CI_BRANCH": "feature/community-groups"}


class BackendEnvironmentTests(unittest.TestCase):
    def bundle(self, env):
        with tempfile.TemporaryDirectory() as temp:
            index = Path(temp) / "index.html"
            index.write_text(source, encoding="utf-8")
            page = index.with_name("verify-email.html")
            page.write_text(confirmation, encoding="utf-8")
            mode = config["configure"](index, env)
            self.assertEqual(config["verify"](index, env), mode)
            self.assertEqual((index.parent / "benza-backend-environment.txt").read_text(), mode)
            return mode, index.read_text(encoding="utf-8"), page.read_text(encoding="utf-8")

    def test_public_build_preserves_web_client(self):
        self.assertEqual(self.bundle({"CI_WORKFLOW": "App Store", "CI_BRANCH": "main"}), ("production", source, confirmation))

    def test_internal_build_uses_staging_host_key_and_verifier(self):
        mode, index, page = self.bundle({**groups, "CI_BRANCH": "review/ios-1.1.1-candidate"})
        self.assertEqual(mode, "staging")
        self.assertNotIn(config["PRODUCTION"], page)
        self.assertEqual(page.count(config["STAGING_KEY"]), 2)
        self.assertNotIn("emailRedirectTo:'https://benzabullion.com/verify-email.html'", index)
        self.assertIn("const redirectTo=isBenzaNativeRuntime()?undefined:location.origin+location.pathname;", index)
        self.assertNotIn(config["PRODUCTION"], index)
        self.assertIn(config["STAGING_KEY"], index)
        self.assertNotIn("benza-storekit-verifier.vercel.app", index)
        self.assertEqual(index.count(f'{config["STAGING"]}/functions/v1/benza-storekit-entitlement'), 2)

    def test_archive_with_production_client_in_groups_fails(self):
        with tempfile.TemporaryDirectory() as temp:
            index = Path(temp) / "index.html"
            index.write_text(source, encoding="utf-8")
            (index.parent / "benza-backend-environment.txt").write_text("staging", encoding="utf-8")
            with self.assertRaises(ValueError):
                config["verify"](index, groups)

    def test_combined_release_branches_require_internal_staging(self):
        for branch in ("integration/auth-community-111-dec13", "release/community-groups-internal-1.1.1-additions"):
            with self.subTest(branch=branch):
                mode, index, page = self.bundle({**groups, "CI_BRANCH": branch})
                self.assertEqual(mode, "staging")
                self.assertIn('<div class="authSub">Staging · Test accounts only</div>', index)
                self.assertNotIn(config["PRODUCTION"], index + page)
                with self.assertRaises(ValueError):
                    self.bundle({"CI_BRANCH": branch, "CI_WORKFLOW": "App Store"})

    def test_existing_full_internal_workflow_is_release_only(self):
        env = {"CI_WORKFLOW": "Groups Internal TestFlight 2", "CI_BRANCH": "release/community-groups-internal-1.1.1-additions"}
        self.assertEqual(self.bundle(env), ("production", source, confirmation))
        for invalid in ({"CI_BRANCH": "integration/auth-community-111-dec13"}, {"CI_BRANCH": "main"},
                        {"BENZA_BACKEND_ENVIRONMENT": "staging"}):
            with self.assertRaises(ValueError):
                self.bundle({**env, **invalid})

    def test_reject_packaged_staging_harness(self):
        with tempfile.TemporaryDirectory() as temp:
            index = Path(temp) / "index.html"
            index.write_text(source, encoding="utf-8")
            index.with_name("verify-email.html").write_text(confirmation, encoding="utf-8")
            config["configure"](index, groups)
            index.with_name("staging-auth.html").touch()
            with self.assertRaisesRegex(ValueError, "Staging harness"):
                config["verify"](index, groups)

    def test_mixed_environment_fails_build(self):
        for env in (
            {**groups, "BENZA_BACKEND_ENVIRONMENT": "production"},
            {**groups, "CI_BRANCH": "main"},
            {"CI_WORKFLOW": "App Store", "CI_BRANCH": "feature/community-groups"},
            {"CI_WORKFLOW": "App Store", "CI_BRANCH": "review/ios-1.1.1-candidate"},
            {"CI_WORKFLOW": "App Store", "BENZA_BACKEND_ENVIRONMENT": "staging"},
        ):
            with self.subTest(env=env), self.assertRaises(ValueError):
                self.bundle(env)


if __name__ == "__main__":
    unittest.main()
