"""Read-only production probe for scheduled CI and manual release checks."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import math
import os
import sys
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen
from zoneinfo import ZoneInfo

PROJECT = "wblibufurkquqgcavzim"
API = f"https://{PROJECT}.supabase.co"
PRIMARY = f"{API}/functions/v1/benza-market-prices"
RELAY = "https://benza-market-relay.vercel.app/api/quote?symbol="
METALS = {"gold": "XAU", "silver": "XAG", "platinum": "XPT", "palladium": "XPD", "copper": "HG"}
MAX_QUOTE_AGE = 20 * 60


def fetch_json(url):
    request = Request(url, headers={"Accept": "application/json", "Cache-Control": "no-cache"})
    with urlopen(request, timeout=12) as response:
        return json.load(response)


def regular_pause(now):
    local = now.astimezone(ZoneInfo("America/Chicago"))
    day = local.weekday()
    return (day == 5 or (day == 4 and local.hour >= 16) or
            (day == 6 and local.hour < 17) or (day < 4 and local.hour == 16))


def freshness_required(now):
    # Allow the provider time to publish after reopening.
    return not regular_pause(now) and not regular_pause(now - timedelta(minutes=15))


def quote_errors(price, stamp, now, check_age):
    errors = []
    try:
        if isinstance(price, bool) or not math.isfinite(float(price)) or float(price) <= 0:
            raise ValueError()
    except (ValueError, TypeError, OverflowError):
        errors.append("missing or invalid price")
    try:
        quoted_at = datetime.fromisoformat(stamp)
        age = (now - quoted_at).total_seconds()
        if age < -60:
            errors.append("provider timestamp in the future")
        elif check_age and age > MAX_QUOTE_AGE:
            errors.append(f"provider quote is {round(age / 60)} minutes old")
    except (ValueError, TypeError, OverflowError):
        errors.append("missing or invalid provider timestamp")
    return errors


def probe_primary(now, check_age):
    data = fetch_json(PRIMARY)
    if data.get("success") is not True:
        return ["market pricing response reported failure"]
    errors = []
    for metal in METALS:
        errors.extend(f"{metal}: {error}" for error in quote_errors(
            data.get("prices", {}).get(metal),
            data.get("source_updated_at", {}).get(metal), now, check_age,
        ))
    if check_age:
        errors.extend(f"{metal}: provider refresh failed" for metal in data.get("stale_metals", []))
    return errors


def probe_relay(symbol, now, check_age):
    data = fetch_json(RELAY + symbol)
    if data.get("symbol") != symbol:
        return ["relay returned a different symbol"]
    return quote_errors(data.get("price"), data.get("updatedAt") or data.get("timestamp"), now, check_age)


class NoHealthRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("Health endpoint redirect refused")


def probe_worker_health():
    token = os.environ.get("BENZA_MONITOR_HTTP_TOKEN")
    if not token:
        return ["HTTP monitor credential is unset"]
    request = Request(
        f"{API}/functions/v1/benza-monitor-health",
        headers={"Accept": "application/json", "X-Benza-Monitor-Token": token},
    )
    try:
        with build_opener(NoHealthRedirect()).open(request, timeout=12) as response:
            payload = json.loads(response.read(1025))
    except (OSError, ValueError):
        return ["worker health endpoint could not be verified"]
    messages = {
        "notification_worker_healthy": "price-alert worker unhealthy or no success in five minutes",
        "portfolio_snapshots_recent": "no portfolio snapshot captured in 35 minutes",
    }
    if not isinstance(payload, dict) or payload.keys() != messages.keys() or any(
        type(value) is not bool for value in payload.values()
    ):
        return ["worker health endpoint returned invalid signals"]
    return [message for key, message in messages.items() if not payload[key]]


def main():
    now = datetime.now(timezone.utc)
    check_age = freshness_required(now)
    with ThreadPoolExecutor(max_workers=7) as executor:
        checks = {"primary": executor.submit(probe_primary, now, check_age)}
        checks.update({f"relay {metal}": executor.submit(probe_relay, symbol, now, check_age)
                       for metal, symbol in METALS.items()})
        checks["workers"] = executor.submit(probe_worker_health)
        failed = False
        for name, future in checks.items():
            try:
                errors = future.result()
            except Exception as error:
                errors = [f"probe failed ({type(error).__name__})"]
            for error in errors:
                print(f"{name}: {error}", file=sys.stderr)
            failed |= bool(errors)
    if not failed:
        print(f"Primary and all five relay prices valid (provider freshness {'checked' if check_age else 'paused'}).")
        print("HTTP worker checks passed: notification worker and portfolio snapshots.")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
