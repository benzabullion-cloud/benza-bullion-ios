"""Validate the Xcode Cloud workflow and configure the packaged web client."""
import hashlib
import os
from pathlib import Path
import re
import sys

PRODUCTION = "wblibufurkquqgcavzim.supabase.co"
STAGING = "ntyxwzjbirqlhopjhnni.supabase.co"
STAGING_LABEL = "Staging · Test accounts only"
GROUPS_WORKFLOW = "Groups Internal TestFlight"
INTERNAL_BRANCHES = {
    "feature/community-groups",
    "review/ios-1.1.1-candidate",
    "integration/auth-community-111-dec13",
    "release/community-groups-internal-1.1.1-additions",
}
STAGING_KEY = "sb_publishable_zdIj5zF1OTng_Brl22MP1g_LRTkVAwy"
STAGING_KEY_SHA256 = "9c98bcb4953e07ff50412de8da87f0340ee97a917ac9a1e6d4f16fb91160704e"


def expected_mode(env):
    # The existing production-connected internal workflow is only for the release branch.
    if env.get("CI_WORKFLOW") == "Groups Internal TestFlight 2":
        if (env.get("CI_BRANCH") != "release/community-groups-internal-1.1.1-additions"
                or env.get("BENZA_BACKEND_ENVIRONMENT", "production") != "production"):
            raise ValueError("Production-connected internal workflow requires the 1.1.1 release branch")
        return "production"
    internal = env.get("CI_WORKFLOW") == GROUPS_WORKFLOW
    mode = env.get("BENZA_BACKEND_ENVIRONMENT", "staging" if internal else "production")
    if mode not in {"production", "staging"}:
        raise ValueError("Unknown Benza backend environment")
    if env.get("CI_BRANCH") in INTERNAL_BRANCHES and not internal:
        raise ValueError("Groups must use the internal TestFlight workflow")
    if internal and env.get("CI_BRANCH") not in INTERNAL_BRANCHES:
        raise ValueError("Groups staging is restricted to the designated internal branches")
    if (mode == "staging") != internal:
        raise ValueError("Staging requires the designated Groups workflow and explicit opt-in")

    return mode


def configure(index, env):
    mode = expected_mode(env)
    source = index.read_text(encoding="utf-8")
    url = re.search(r"^const SUPABASE_URL='([^']+)';$", source, re.MULTILINE)
    public_key = re.search(r"^const SUPABASE_PUBLISHABLE_KEY='([^']+)';$", source, re.MULTILINE)
    if not url or url.group(1) != f"https://{PRODUCTION}" or not public_key:
        raise ValueError("Expected unmodified production web client inputs")
    if mode == "staging":
        staging_key = STAGING_KEY
        if (not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", staging_key)
                or staging_key == public_key.group(1)
                or hashlib.sha256(staging_key.encode()).hexdigest() != STAGING_KEY_SHA256):
            raise ValueError("A separate staging publishable key is required")
        output = source.replace(url.group(0), f"const SUPABASE_URL='https://{STAGING}';")
        output = output.replace(public_key.group(0), f"const SUPABASE_PUBLISHABLE_KEY='{staging_key}';")
        tagline = "Your metals. Your stack. All in one place."
        if output.count(tagline) != 1:
            raise ValueError("Check staging login label placement")
        output = output.replace(tagline, STAGING_LABEL)
        verifier = "https://benza-storekit-verifier.vercel.app/api/storekit-entitlement"
        if output.count(verifier) != 2:
            raise ValueError("StoreKit routing changed and requires staging review")
        output = output.replace(verifier, f"https://{STAGING}/functions/v1/benza-storekit-entitlement")
        if PRODUCTION in output or public_key.group(1) in output:
            raise ValueError("Production backend present in packaged staging web client")
        redirect = "emailRedirectTo:'https://benzabullion.com/verify-email.html'"
        if output.count(redirect) != 2:
            raise ValueError("Signup redirect configuration requires staging review")
        output = output.replace(f",options:{{{redirect}}}", "").replace(f",{redirect}", "")
        # Use the staging project's configured landing page for native recovery too.
        reset_target = "isBenzaNativeRuntime()?'https://benzabullion.com/index.html':location.origin+location.pathname"
        if output.count(reset_target) != 1:
            raise ValueError("Password reset redirect configuration requires staging review")
        output = output.replace(reset_target, "isBenzaNativeRuntime()?undefined:location.origin+location.pathname")
        confirmation = index.with_name("verify-email.html")
        page = confirmation.read_text(encoding="utf-8")
        if page.count(PRODUCTION) != 2 or page.count(public_key.group(1)) != 2:
            raise ValueError("Confirmation page backend configuration requires staging review")
        page = page.replace(PRODUCTION, STAGING).replace(public_key.group(1), staging_key)
        confirmation.write_text(page, encoding="utf-8")
        index.write_text(output, encoding="utf-8")
    marker = index.parent / "benza-backend-environment.txt"
    marker.write_text(mode, encoding="utf-8")
    return mode


def verify(index, env):
    mode = expected_mode(env)
    marker = index.parent / "benza-backend-environment.txt"
    source = index.read_text(encoding="utf-8")
    if any(index.parent.rglob("staging-auth.html")):
        raise ValueError("Staging harness found in packaged web client")
    if marker.read_text(encoding="utf-8") != mode:
        raise ValueError("Archived backend marker does not match the workflow")
    if (STAGING_LABEL in source) != (mode == "staging"):
        raise ValueError("Login label does not match the archived backend")
    allowed = STAGING if mode == "staging" else PRODUCTION
    forbidden = PRODUCTION if mode == "staging" else STAGING
    if f"const SUPABASE_URL='https://{allowed}';" not in source or forbidden in source:
        raise ValueError("Archived backend URL does not match the workflow")
    if mode == "staging" and (
        f"const SUPABASE_PUBLISHABLE_KEY='{STAGING_KEY}';" not in source
        or "benza-storekit-verifier.vercel.app" in source
    ):
        raise ValueError("Archived staging credentials or StoreKit routing did not match")
    confirmation = index.with_name("verify-email.html").read_text(encoding="utf-8")
    if confirmation.count(allowed) != 2 or forbidden in confirmation:
        raise ValueError("Archived confirmation page backend does not match the workflow")
    if mode == "staging" and (
        confirmation.count(STAGING_KEY) != 2
        or "isBenzaNativeRuntime()?'https://benzabullion.com/index.html'" in source
        or "emailRedirectTo:'https://benzabullion.com/verify-email.html'" in source
    ):
        raise ValueError("Archived staging confirmation configuration did not match")
    return mode


if __name__ == "__main__":
    try:
        arguments = sys.argv[1:]
        verify_archive = len(arguments) == 2 and arguments[0] == "--verify"
        action = verify if verify_archive else configure
        print("Benza backend environment", action(Path(arguments[-1]), os.environ))
    except (ValueError, OSError) as error:
        sys.exit(f"error: {error}")
