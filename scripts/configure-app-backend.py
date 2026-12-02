"""Validate the Xcode Cloud workflow and configure the packaged web client."""
import hashlib
import os
from pathlib import Path
import re
import sys

PRODUCTION = "wblibufurkquqgcavzim.supabase.co"
STAGING = "ntyxwzjbirqlhopjhnni.supabase.co"
GROUPS_WORKFLOW = "Groups Internal TestFlight"
STAGING_KEY = "sb_publishable_zdIj5zF1OTng_Brl22MP1g_LRTkVAwy"
STAGING_KEY_SHA256 = "9c98bcb4953e07ff50412de8da87f0340ee97a917ac9a1e6d4f16fb91160704e"


def expected_mode(env):
    internal = env.get("CI_WORKFLOW") == GROUPS_WORKFLOW
    mode = env.get("BENZA_BACKEND_ENVIRONMENT", "staging" if internal else "production")
    if mode not in {"production", "staging"}:
        raise ValueError("Unknown Benza backend environment")
    if env.get("CI_BRANCH") == "feature/community-groups" and not internal:
        raise ValueError("Groups must use the internal TestFlight workflow")
    if internal and env.get("CI_BRANCH") != "feature/community-groups":
        raise ValueError("Groups staging is restricted to the Groups development branch")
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
        verifier = "https://benza-storekit-verifier.vercel.app/api/storekit-entitlement"
        if output.count(verifier) != 2:
            raise ValueError("StoreKit routing changed and requires staging review")
        output = output.replace(verifier, f"https://{STAGING}/functions/v1/benza-storekit-entitlement")
        if PRODUCTION in output or public_key.group(1) in output:
            raise ValueError("Production backend present in packaged staging web client")
        index.write_text(output, encoding="utf-8")
    marker = index.parent / "benza-backend-environment.txt"
    marker.write_text(mode, encoding="utf-8")
    return mode


def verify(index, env):
    mode = expected_mode(env)
    marker = index.parent / "benza-backend-environment.txt"
    source = index.read_text(encoding="utf-8")
    if marker.read_text(encoding="utf-8") != mode:
        raise ValueError("Archived backend marker does not match the workflow")
    allowed = STAGING if mode == "staging" else PRODUCTION
    forbidden = PRODUCTION if mode == "staging" else STAGING
    if f"const SUPABASE_URL='https://{allowed}';" not in source or forbidden in source:
        raise ValueError("Archived backend URL does not match the workflow")
    if mode == "staging" and (
        f"const SUPABASE_PUBLISHABLE_KEY='{STAGING_KEY}';" not in source
        or "benza-storekit-verifier.vercel.app" in source
    ):
        raise ValueError("Archived staging credentials or StoreKit routing did not match")
    return mode


if __name__ == "__main__":
    try:
        arguments = sys.argv[1:]
        verify_archive = len(arguments) == 2 and arguments[0] == "--verify"
        action = verify if verify_archive else configure
        print("Benza backend environment", action(Path(arguments[-1]), os.environ))
    except (ValueError, OSError) as error:
        sys.exit(f"error: {error}")
